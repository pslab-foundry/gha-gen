import type { Configuration, EcosystemModule, ModuleContext } from '../../api/configuration.js';
import type { ExecutionPlan, LogicalTask } from '../../api/task.js';
import type { Job, Step, Workflow, YamlValue } from '../../api/workflow.js';
import { expression } from '../../api/workflow.js';
import { pattern, planTasks } from '../model/planner.js';
import { foldMatrices } from './matrix.js';
import { gridCell, jobName, namingFor, stageRank } from './naming.js';
import { validateWorkflow } from '../model/validation.js';
import { actionResolver, resolveRunner } from './catalog.js';
import { boolean, choice, id, keys, object, path, string, strings } from './input.js';
import { gradleScript, gradleScriptPath, lowerPlan, nameReports, reportArtifactPrefix, reportScript, reportScriptPath } from './lowering.js';
import { branchList, documentationJobs, releaseJob, uncached } from './delivery.js';
import type { ScriptSettings } from './scripts.js';
import { managedRelease } from './publishing.js';
import type { ComponentInfo } from './publishing.js';
import { dispatcher, requireValidation, gateCommand, teamPullRequest } from './changes.js';
import { pythonModule } from '../ecosystems/python.js';
import { gradleModule } from '../ecosystems/gradle.js';
import { nodeModule } from '../ecosystems/node.js';
import { latexModule } from '../ecosystems/latex.js';
import { genericModule } from '../ecosystems/generic.js';
export interface Compilation {
    readonly tasks: readonly LogicalTask[];
    readonly plan: ExecutionPlan;
    readonly workflow: Workflow;
    /** Script files the workflow runs, by repository path. */
    readonly scripts: Readonly<Record<string, string>>;
    /** Further workflows (e.g. publication), by file name. */
    readonly workflows: Readonly<Record<string, Workflow>>;
    /** Further generated YAML files (e.g. `.releaserc.yaml`), by repository path. */
    readonly files: Readonly<Record<string, unknown>>;
}
const jobKeys = ['name', 'runs-on', 'needs', 'if', 'strategy', 'permissions', 'environment', 'concurrency', 'outputs', 'timeout-minutes', 'steps'];
const stepKeys = ['name', 'id', 'if', 'uses', 'run', 'shell', 'working-directory', 'env', 'with', 'continue-on-error'];
/** `value` with its keys in `order` and its undefined values dropped. */
function reorder<T extends object>(value: { readonly [K in keyof T]?: T[K] | undefined }, order: readonly string[]): T {
    const entries = Object.entries(value).filter(([, v]) => v !== undefined);
    const rank = (k: string) => (order.indexOf(k) + order.length + 1) % (order.length + 1);
    return Object.fromEntries(entries.toSorted(([a], [b]) => rank(a) - rank(b))) as T;
}
const nonEmpty = <T extends object>(map: T | undefined): T | undefined => map && Object.keys(map).length ? map : undefined;
/** Concrete runner images; conventional key order for review; drop defaults that GitHub rejects or that add noise (empty env/with, working-directory '.'). */
function conventional(jobs: Readonly<Record<string, Job>>): Record<string, Job> {
    const step = (s: Step): Step => reorder<Step>({ ...s, env: nonEmpty(s.env), with: nonEmpty(s.with), 'working-directory': s['working-directory'] === '.' ? undefined : s['working-directory'] }, stepKeys);
    return Object.fromEntries(Object.entries(jobs).map(([id, job]) => [id, reorder<Job>({ ...job, 'runs-on': resolveRunner(job['runs-on']), steps: job.steps.map(step) }, jobKeys)]));
}
/** Branch glob filters for push triggers (`*` within a path segment, `**` across segments); `source` keeps the glob. */
function pushFilters(v: unknown, fallback: readonly string[]): { source: string; test(branch: string): boolean }[] {
    return strings(v, 'branches.push', [...fallback]).map(source => {
        if (!/^[A-Za-z0-9_.*][A-Za-z0-9_./*-]*$/.test(source) || source.includes('..'))
            throw new Error(`branches.push: unsupported pattern ${source}`);
        const regex = new RegExp(`^${source.replace(/[.]/g, '\\.').replace(/\*\*|\*/g, m => m === '**' ? '.*' : '[^/]*')}$`);
        return { source, test: (branch: string) => regex.test(branch) };
    });
}
/** Suggests the current id for a pattern written for an earlier id scheme, by shared words and numbers. */
// shortcut: token overlap, not a full mapping of the old ids; enough to point at the renamed task.
function hint(glob: string, tasks: readonly LogicalTask[]): string {
    const words = (s: string) => s.toLowerCase().match(/[a-z]+|\d+/g) ?? [];
    const wanted = new Set(words(glob));
    const score = (t: LogicalTask) => words(t.id).filter(w => wanted.has(w)).length - words(t.id).filter(w => !wanted.has(w)).length / 10;
    const best = [...tasks].sort((a, b) => score(b) - score(a))[0];
    return best && score(best) > 0 ? ` (task ids look like ${best.id}; did you mean it?)` : '';
}
export const builtinModules: readonly EcosystemModule[] = [gradleModule, pythonModule, nodeModule, latexModule, genericModule];
/** One summary per phase (the gate's, the release's): setup-gradle adds none unless a step asks for one. */
function quiet(jobs: Record<string, Job>): Record<string, Job> {
    const step = (s: Step): Step => s.uses?.startsWith('gradle/actions/setup-gradle@') ? { ...s, with: { 'add-job-summary': 'never', ...s.with } } : s;
    return Object.fromEntries(Object.entries(jobs).map(([id, j]) => [id, { ...j, steps: j.steps.map(step) }]));
}
/** What becomes a script: one-line commands longer than `width` by more than a tenth, and the steps named by the patterns. */
export function scriptSettings(config: Configuration): ScriptSettings {
    const scripts = object(config.scripts ?? {}, 'scripts');
    keys(scripts, ['width', 'always', 'never'], 'scripts');
    const width = scripts['width'] ?? 80;
    if (typeof width !== 'number' || !Number.isInteger(width) || width < 1)
        throw new Error('scripts.width must be a positive integer');
    return { width, always: strings(scripts['always'], 'scripts.always', []), never: strings(scripts['never'], 'scripts.never', []) };
}
/** Days that GitHub keeps uploaded artifacts, and the task reports behind the gate's summary. */
function retentionDays(raw: unknown): { artifacts: number; reports: number } {
    const r = object(raw ?? {}, 'retention');
    keys(r, ['artifacts', 'reports'], 'retention');
    const days = (key: string, fallback: number): number => {
        const value = r[key] ?? fallback;
        if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 90)
            throw new Error(`retention ${key}: expected 1..90 days`);
        return value;
    };
    return { artifacts: days('artifacts', 30), reports: days('reports', 7) };
}
/** Time budgets of the jobs gha-gen writes itself. Those running a project's own release command may also publish, which may be long. */
const budgets: Readonly<Record<string, number>> = { changes: 10, gate: 10, 'release-summary': 10, pages: 30, 'release-dry-run': 30 };
const publicationBudget = 120;
export function compile(input: Configuration, modules: readonly EcosystemModule[] = builtinModules): Compilation {
    const config = object(input, 'configuration');
    keys(config, ['schemaVersion', 'name', 'profile', 'options', 'components', 'execution', 'branches', 'release', 'documentation', 'mergeQueue', 'pullRequests', 'scheduled', 'actions', 'changes', 'renovate', 'retention', 'scripts'], 'configuration');
    if (config['schemaVersion'] !== 1)
        throw new Error('Unsupported schemaVersion; expected 1');
    scriptSettings(input);
    const retention = retentionDays(config['retention']);
    const catalog = object(config['actions'] ?? {}, 'actions');
    const overrides: Record<string, string> = {};
    for (const [key, value] of Object.entries(catalog))
        overrides[key] = string(value, 'action');
    const action = actionResolver(overrides);
    const execution = object(config['execution'] ?? {}, 'execution');
    keys(execution, ['strategy', 'failFast', 'buildFirst', 'cancelSuperseded', 'timeoutMinutes', 'timeouts', 'groups', 'expectedFailures'], 'execution');
    const expectedFailures = strings(execution['expectedFailures'], 'execution expectedFailures', []);
    const groups = Object.fromEntries(Object.entries(object(execution['groups'] ?? {}, 'execution groups')).map(([g, globs]) => [g, strings(globs, `execution groups ${g}`)]));
    const cancelSuperseded = boolean(execution['cancelSuperseded'], 'cancelSuperseded', true);
    const timeout = execution['timeoutMinutes'];
    if (timeout !== undefined && (typeof timeout !== 'number' || !Number.isInteger(timeout) || timeout < 1 || timeout > 360))
        throw new Error('timeoutMinutes must be an integer in 1..360');
    const timeouts = Object.entries(object(execution['timeouts'] ?? {}, 'execution timeouts')).map(([glob, minutes]) => {
        if (typeof minutes !== 'number' || !Number.isInteger(minutes) || minutes < 1 || minutes > 360)
            throw new Error(`execution timeouts ${glob}: expected an integer in 1..360`);
        return { glob, minutes };
    });
    const strategy = choice(execution['strategy'], 'strategy', ['parallel', 'by-runtime', 'compact', 'matrix'] as const, 'by-runtime');
    const failFast = boolean(execution['failFast'], 'failFast');
    const buildFirst = boolean(execution['buildFirst'], 'buildFirst', true);
    const branches = object(config['branches'] ?? {}, 'branches');
    keys(branches, ['stable', 'push'], 'branches');
    const stable = branchList(branches['stable']);
    const release = config['release'] === undefined ? undefined : object(config['release'], 'release');
    const releaseBranches = release?.['branches'] === undefined ? [] : branchList(release['branches']);
    // Other branches are validated by their pull requests; validating their pushes too would run everything twice.
    // Validating every branch push and only external pull requests runs each change once; `all` validates every pull request, so pushes default to the branches that deliver.
    const external = choice(config['pullRequests'], 'pullRequests', ['external', 'all'] as const, 'external') === 'external';
    const push = pushFilters(branches['push'], external ? ['**'] : [...new Set([...stable, ...releaseBranches])]);
    if (external && !push.some(p => p.source === '**'))
        throw new Error('branches.push must include "**" when pullRequests is external: a pull request from an unlisted branch would be validated by neither run. Set pullRequests: all to validate pull requests instead');
    for (const [kind, list] of [['stable', stable], ['release', releaseBranches]] as const)
        for (const b of list)
            if (!push.some(p => p.test(b)))
                throw new Error(`${kind} branch ${b} is not matched by branches.push, so it could never be delivered`);
    const components: Record<string, unknown> = config['components'] !== undefined ? object(config['components'], 'components') : { project: { profile: config['profile'], options: config['options'] } };
    if (config['components'] !== undefined && (config['profile'] !== undefined || config['options'] !== undefined))
        throw new Error('Choose profile/options or components, not both');
    if (!Object.keys(components).length)
        throw new Error('At least one component required');
    const tasks: LogicalTask[] = [];
    const infos: Record<string, ComponentInfo> = {};
    const needed: Record<string, string[]> = {};
    for (const [name, raw] of Object.entries(components).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) {
        id(name, 'component id');
        const c = object(raw, 'component');
        keys(c, ['profile', 'path', 'options', 'needs'], 'component');
        needed[name] = strings(c['needs'], `${name} needs`, [], true);
        const profile = string(c['profile'], 'profile');
        const mod = modules.filter(m => m.profiles.includes(profile));
        if (mod.length !== 1)
            throw new Error(`Unknown or ambiguous profile: ${profile}`);
        const context: ModuleContext = { id: name, path: path(c['path'], 'component path'), profile, options: object(c['options'] ?? {}, 'options'), action, retentionDays: retention.artifacts };
        infos[name] = { profile, path: context.path };
        tasks.push(...mod[0]!.contribute(context));
    }
    if (!tasks.length)
        throw new Error('No validation tasks');
    // A single-component repository leaves the component out of names and ids.
    if (Object.keys(components).length === 1) {
        const bare = (id: string) => id.replace(/^[^.]+\.(?=.)/, '');
        tasks.splice(0, tasks.length, ...tasks.map(t => t.component === undefined ? t : { ...t, id: bare(t.id), component: undefined, needs: t.needs.map(bare) }));
    }
    for (const t of tasks) {
        if (t.trust !== 'validation' || Object.values(t.permissions).includes('write') || t.condition)
            throw new Error(`Component task ${t.id} must be unconditional and read-only; use isolated deployment modules for privileged operations`);
    }
    for (const t of tasks)
        if (/\$\{\{[^}]*\bsecrets\b/i.test(JSON.stringify(t)))
            throw new Error(`Validation task ${t.id} must not request secrets`);
    // Build (compilation and static checks) runs first: a broken component stops before its own Test suites start.
    const builds = tasks.filter(t => t.stage === 'build');
    const buildsOf = (component: string | undefined): string[] => builds.filter(b => b.component === component).map(b => b.id);
    for (const [name, others] of Object.entries(needed))
        for (const other of others) {
            if (!Object.hasOwn(needed, other))
                throw new Error(`${name} needs: unknown component ${other}`);
            if (other === name)
                throw new Error(`${name} needs: a component cannot need itself`);
            if (!buildsOf(other).length)
                throw new Error(`${name} needs: ${other} has no Build to wait for`);
        }
    tasks.splice(0, tasks.length, ...tasks.map(t => {
        const own = buildFirst && t.stage !== 'build' ? buildsOf(t.component) : [];
        // What a component needs, its own Build may use too.
        return { ...t, needs: [...new Set([...t.needs, ...(needed[t.component ?? ''] ?? []).flatMap(buildsOf), ...own])] };
    }));
    for (const glob of expectedFailures) {
        const matched = tasks.filter(t => pattern(glob).test(t.id));
        if (!matched.length)
            throw new Error(`execution expectedFailures: pattern ${glob} matches no task${hint(glob, tasks)}`);
        for (const t of matched)
            tasks[tasks.indexOf(t)] = { ...t, expectedFailure: true };
    }
    for (const [g, globs] of Object.entries(groups))
        for (const glob of globs)
            if (!tasks.some(t => pattern(glob).test(t.id)))
                throw new Error(`execution groups ${g}: pattern ${glob} matches no task${hint(glob, tasks)}`);
    // Matrices start from one job per task and fold the jobs that differ only in task, runner and runtime.
    const planned = planTasks(tasks, strategy === 'matrix' ? 'parallel' : strategy, { groups });
    const lowered = lowerPlan(planned, action, failFast, retention.reports);
    const { plan, jobs: folded } = strategy === 'matrix' ? foldMatrices(planned, lowered, failFast, new Set(Object.keys(groups))) : { plan: planned, jobs: lowered };
    const jobs = nameReports(folded);
    const reserved = ['gate', 'docs', 'pages', 'release', 'release-dry-run', 'release-summary', 'changes'];
    if (reserved.some(k => Object.hasOwn(jobs, k)))
        throw new Error('Task uses a reserved job id');
    const docs = documentationJobs(config['documentation'], stable, action, retention.artifacts);
    if (docs.build) {
        if (/\$\{\{[^}]*\bsecrets\b/i.test(JSON.stringify(docs.build)))
            throw new Error('Documentation validation must not request secrets');
        const buildJobs = plan.jobs.filter(j => j.tasks.some(t => t.stage === 'build')).map(j => j.id);
        jobs['docs'] = buildFirst && buildJobs.length ? { ...docs.build, needs: buildJobs } : docs.build;
    }
    const managed = release?.['managed'] === true ? managedRelease(config['release'], stable, jobs, infos, action) : undefined;
    if (release && release['managed'] !== undefined && typeof release['managed'] !== 'boolean')
        throw new Error('release managed: expected boolean');
    if (!managed && release?.['publish'] !== undefined)
        throw new Error('release publish requires a managed semantic-release (managed: true)');
    const delivery = managed ? managed.job : releaseJob(config['release'], stable, jobs, action);
    for (const key of Object.keys(managed?.calls ?? {}))
        if (Object.hasOwn(jobs, key))
            throw new Error(`Job ${key} collides with a publication job`);
    const dispatch = dispatcher(config['changes']);
    // Team pull requests skip validation; with a dispatcher, skipping it skips every job that requires it.
    const unlessTeam = (job: Job): Job => {
        const condition = job.if?.startsWith('${{ ') ? job.if.slice(4, -3).trim() : job.if;
        return { ...job, if: expression(`!(${teamPullRequest})${condition ? ` && (${condition})` : ''}`) };
    };
    if (dispatch) {
        for (const [key, job] of Object.entries(jobs))
            jobs[key] = requireValidation(job);
        jobs['changes'] = external ? unlessTeam(dispatch) : dispatch;
    }
    else if (external)
        for (const [key, job] of Object.entries(jobs))
            jobs[key] = unlessTeam(job);
    const needs = Object.keys(jobs);
    // Gate grid: each task's job and cell, in stage order.
    const naming = namingFor(tasks);
    const owners = plan.jobs.flatMap(j => j.tasks.map(t => ({ t, job: j.id }))).sort((a, b) => stageRank(a.t) - stageRank(b.t));
    const grid = Object.fromEntries(owners.map(({ t, job }) => [t.id, [job, ...gridCell(t, naming)]]));
    // Matrix job names hold matrix expressions, which the gate cannot evaluate, so task jobs are named from their tasks.
    const names = Object.fromEntries(needs.filter(k => k !== 'changes').map(k => { const p = plan.jobs.find(j => j.id === k); return [k, p ? jobName(p.tasks, naming) : jobs[k]!.name ?? k]; }));
    const gate: Job = { name: external ? expression(`(${teamPullRequest}) && 'Gate · on push' || 'Gate'`) : 'Gate', 'runs-on': 'ubuntu-latest', needs, if: expression('always()'), permissions: {}, steps: [
        // Absent records (e.g. ignored-only pushes) must not fail the gate; job results decide it.
        { name: 'Download task reports', uses: action('download'), 'continue-on-error': true, with: { pattern: `${reportArtifactPrefix}*`, 'merge-multiple': true, path: `${expression('runner.temp')}/gha-gen-reports` } },
        { name: 'All required jobs succeeded', shell: 'bash', env: { NEEDS: expression('toJSON(needs)'), REPORTS: `${expression('runner.temp')}/gha-gen-reports`, TASKS: JSON.stringify(grid), JOBS: JSON.stringify(names), ...(external ? { TEAM: expression(teamPullRequest) } : {}) }, run: gateCommand(Boolean(dispatch), external) },
    ] };
    jobs['gate'] = gate;
    if (delivery)
        jobs['release'] = uncached(dispatch ? requireValidation(delivery) : delivery);
    if (managed?.dryRun)
        jobs['release-dry-run'] = uncached(dispatch ? requireValidation(managed.dryRun) : managed.dryRun);
    if (docs.deploy)
        jobs['pages'] = dispatch ? requireValidation(docs.deploy) : docs.deploy;
    if (managed?.summary)
        jobs['release-summary'] = managed.summary;
    const publications = Object.fromEntries(Object.entries(managed?.workflows ?? {}).map(([file, w]) => [file.replace(/\.yml$/, ''), uncached(w.jobs['publish'] as Job)]));
    const ownRelease = Boolean(managed) || release?.['provider'] === 'timestamp';
    // Matrix cells each run one suite, so they need a smaller budget than jobs running several in sequence.
    const validation = timeout ?? (strategy === 'matrix' ? 30 : 60);
    const budgeted = (all: Readonly<Record<string, Job>>, fallback: (key: string) => number): Record<string, Job> =>
        // Later patterns win, so specific overrides can follow broad ones.
        Object.fromEntries(Object.entries(all).map(([key, job]) => [key, { ...job, 'timeout-minutes': timeouts.findLast(({ glob }) => pattern(glob).test(key))?.minutes ?? fallback(key) }]));
    for (const { glob } of timeouts)
        if (![...Object.keys(jobs), ...Object.keys(publications)].some(key => pattern(glob).test(key)))
            throw new Error(`execution timeouts: pattern ${glob} matches no job`);
    Object.assign(jobs, budgeted(jobs, key => budgets[key] ?? (key === 'release' ? ownRelease ? 30 : publicationBudget : validation)));
    const published = budgeted(publications, () => publicationBudget);
    // Branch pushes only: tag pushes (e.g. created by releases) would re-validate an already validated commit.
    const triggers: Record<string, YamlValue> = { push: { branches: push.map(p => p.source) }, pull_request: {}, workflow_dispatch: {} };
    if (boolean(config['mergeQueue'], 'mergeQueue'))
        triggers['merge_group'] = {};
    if (config['scheduled'] !== undefined)
        triggers['schedule'] = [{ cron: string(config['scheduled'], 'scheduled cron') }];
    // A newer commit supersedes a pull request or a non-stable branch; runs of branches that deliver always finish.
    const delivering = JSON.stringify([...new Set([...stable, ...releaseBranches])]).replaceAll("'", "''");
    const cancelOutdated = expression(`github.event_name == 'pull_request' || (github.event_name == 'push' && !contains(fromJSON('${delivering}'), github.ref_name))`);
    // In the order they run: changes first, the summary after the publications it sums up.
    const { 'release-summary': summary, changes, ...rest } = jobs;
    const main = changes ? { changes, ...rest } : rest;
    const workflow: Workflow = { name: string(config['name'], 'workflow name', 'CI/CD'), on: triggers, permissions: { contents: 'read' }, jobs: { ...conventional(quiet(main)), ...managed?.calls, ...(summary ? conventional({ 'release-summary': summary }) : {}) }, ...(cancelSuperseded ? { concurrency: { group: `${expression('github.workflow')}-${expression('github.event.pull_request.number || github.ref')}`, 'cancel-in-progress': cancelOutdated } } : {}) };
    validateWorkflow(workflow);
    const workflows = Object.fromEntries(Object.entries(managed?.workflows ?? {}).map(([file, w]) => [file, { ...w, jobs: conventional(quiet({ publish: published[file.replace(/\.yml$/, '')]! })) }]));
    for (const w of Object.values(workflows))
        validateWorkflow(w);
    return { tasks, plan, workflow, workflows, files: managed?.files ?? {}, scripts: { [reportScriptPath]: reportScript, ...(JSON.stringify(jobs).includes(gradleScriptPath) ? { [gradleScriptPath]: gradleScript } : {}) } };
}
