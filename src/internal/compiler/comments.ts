import type { Document, Scalar, YAMLMap, YAMLSeq } from 'yaml';
import type { Configuration } from '../../api/configuration.js';
import type { LogicalTask } from '../../api/task.js';
import type { Workflow } from '../../api/workflow.js';
import type { Compilation } from './compile.js';
import { branchList } from './delivery.js';
import { stageLabel } from './naming.js';
// Comments say why, from the configuration alone: what YAML and code already show, they leave out.
const width = 110;
/** Text as comment lines of at most `width` characters. */
function wrap(text: string): string[] {
    const lines: string[] = [];
    for (const word of text.split(' ')) {
        const last = lines.at(-1);
        if (last !== undefined && last.length + word.length < width)
            lines[lines.length - 1] = `${last} ${word}`;
        else
            lines.push(word);
    }
    return lines;
}
const list = (words: readonly string[]): string => words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : words.join('');
/** Inputs whose reason does not show, with the text that explains them where they first appear. */
const reasons: Readonly<Record<string, string>> = {
    'persist-credentials: false': 'later steps cannot push with the workflow\'s token',
    'fetch-depth: 0': 'semantic-release reads the whole history and its tags',
    'retries-on-failure: 1': 'gradle-task.sh retries each task on its own instead',
    'build-command: true': 'nothing: the check command does it all',
    'add-job-summary: never': 'the gate writes the one summary of the run',
    'package-manager-cache: false': 'no npm cache: restored already, or credentials are at hand',
    'enable-cache: false': 'validation jobs write the caches; no credentials beside them',
    'cache-disabled: true': 'validation jobs write the caches; no credentials beside them',
    'sparse-checkout-cone-mode: false': 'this folder only, without the files at the root',
    'merge-multiple: true': 'the reports of all jobs in one folder',
};
export interface Comments {
    /** Lines at the top of the file. */
    readonly head: readonly string[];
    readonly decorate: (doc: Document) => void;
}
interface Context { readonly config: Configuration; readonly compilation: Compilation }
function branches(config: Configuration): { stable: string[]; release: string[] } {
    const stable = branchList(config.branches?.stable);
    return { stable, release: config.release?.branches ? branchList(config.release.branches) : stable };
}
/** The pipeline in one line: stages in order, those that run side by side separated by commas. */
function stages(jobs: readonly string[], tasks: readonly LogicalTask[], buildFirst: boolean): string {
    const has = (id: string, label: string) => jobs.includes(id) ? [label] : [];
    const build = tasks.some(t => t.stage === 'build') ? ['Build'] : [];
    const rest = [...new Set(tasks.filter(t => t.stage !== 'build').map(stageLabel)), ...has('docs', 'Docs')];
    const steps = [has('changes', 'Changes'), ...(buildFirst ? [build, rest] : [[...build, ...rest]]), ['Gate'],
        [...has('release', 'Release'), ...has('pages', 'Pages')], jobs.some(j => j.startsWith('publish-')) ? ['Publish'] : []];
    return steps.filter(s => s.length).map(s => s.join(', ')).join(' → ');
}
function ciHead(workflow: Workflow, { config, compilation }: Context): string[] {
    const { stable, release } = branches(config), on = workflow.on as Readonly<Record<string, { branches?: string[] }>>;
    const pushed = on['push']?.branches ?? [];
    const triggers = [
        pushed.includes('**') ? 'pushes to any branch' : `pushes to ${list(pushed)}`,
        config.pullRequests === 'all' ? 'pull requests' : 'pull requests of forks (the others are validated by their pushes)',
        ...('merge_group' in on ? ['the merge queue'] : []), ...('schedule' in on ? ['a schedule'] : []), 'manual runs',
    ];
    return [
        `Stages: ${stages(Object.keys(workflow.jobs), compilation.tasks, config.execution?.buildFirst !== false)}.`,
        `Validates ${list(triggers)}.${workflow.concurrency ? ` A newer commit cancels the run of the one before, except on ${list([...new Set([...stable, ...release])])}.` : ''}`,
    ];
}
/** What a job is for, what it waits for and when it runs. */
function jobComment(id: string, workflow: Workflow, { config, compilation }: Context): string[] {
    const planned = compilation.plan.jobs.find(j => j.id === id), job = workflow.jobs[id]!, pushes = `pushes to ${list(branches(config).release)}`;
    if (planned) {
        const expected = planned.tasks.filter(t => t.expectedFailure).map(t => t.id);
        const builds = planned.needs.filter(n => compilation.plan.jobs.find(j => j.id === n)?.tasks.some(t => t.stage === 'build'));
        const several = planned.tasks.length > 1;
        return [
            `${'strategy' in job ? 'One cell per task' : several ? 'Tasks, one after the other' : 'Task'}: ${planned.tasks.map(t => t.id).join(', ')}.`,
            ...(expected.length ? [`${list(expected)} ${expected.length > 1 ? 'are' : 'is'} expected to fail, which does not fail the job.`] : []),
            ...(builds.length ? [`Waits for ${list(builds)}${planned.tasks.some(t => t.stage === 'build') ? ', which it needs.' : ': what does not build is not tested.'}`] : []),
        ];
    }
    const after = config.release?.manual ? `Runs on ${pushes} and by hand, after the gate` : `Runs on ${pushes}, after the gate`;
    switch (id) {
        case 'changes': return ['Lets pushes that touch only the files of changes.ignore skip the validation.'];
        case 'docs': return ['Builds the documentation, so that a change that breaks it does not pass.'];
        case 'gate': return [`Fails unless every job above succeeded${workflow.jobs['changes'] ? ', or all were rightly skipped' : ''}: the one check to require before merging. Summarizes their tasks.`];
        case 'pages': return [`Runs on pushes to ${list(branches(config).stable)}, after the gate: deploys the site that docs built.`];
        case 'release': return [config.release?.managed
            ? `${after}: semantic-release decides from the commits whether a release is due, and makes its tag, changelog and GitHub release.`
            : config.release?.provider === 'timestamp' ? `${after}: releases validated artifacts, versioned by the time of the run.` : `${after}: the project's own release command.`];
        case 'release-dry-run': return ['On pushes to other branches, shows the release their commits would make. Publishes nothing.'];
        case 'release-summary': return ['Lists the outcome of the release and of each publication.'];
        default: return id.startsWith('publish-') ? [`Publishes the release just made, if any, through ${id}.yml. Re-running this job alone retries it.`] : [];
    }
}
/** Comments of the CI workflow, or of the publication workflow `file`. */
export function comments(file: string, workflow: Workflow, context: Context): Comments {
    const publication = file === 'ci.yml' ? undefined : file.replace(/^publish-|\.yml$/g, '');
    const head = publication === undefined
        ? ciHead(workflow, context)
        : [`Publishes a release to ${publication}: ci.yml calls it after each release. To publish one again:`, `gh workflow run ${file} -f tag=TAG`];
    const above = (id: string) => publication === undefined
        ? jobComment(id, workflow, context)
        : [`Deploys to the environment ${publication}, which can hold its secrets and protection rules.`];
    // Floating labels of the configuration, by the image they stood for when generating.
    const labels = new Map(context.compilation.plan.jobs.flatMap(j => j.tasks.map(t => t.runner)).filter(r => r.includes('-latest')).map(r => [r.replace(/-latest.*/, ''), r]));
    return {
        head: head.flatMap(wrap),
        decorate: doc => {
            const seen = new Set<string>();
            const once = (value: Scalar | undefined, key: string, text: string | undefined): void => {
                if (value === undefined || text === undefined || seen.has(key))
                    return;
                seen.add(key);
                value.comment = ` ${text}`;
            };
            for (const [i, { key, value: job }] of (doc.get('jobs') as YAMLMap<Scalar<string>, YAMLMap>).items.entries()) {
                key.commentBefore = above(key.value).flatMap(wrap).map(l => ` ${l}`).join('\n');
                key.spaceBefore = i > 0;
                const image = job!.get('runs-on', true) as Scalar<string> | undefined;
                if (image)
                    once(image, `runs-on: ${image.value}`, labels.get(image.value.split('-')[0]!));
                for (const step of (job!.get('steps') as YAMLSeq<YAMLMap> | undefined)?.items ?? [])
                    for (const input of (step.get('with') as YAMLMap<Scalar<string>, Scalar> | undefined)?.items ?? []) {
                        const setting = `${input.key.value}: ${String(input.value?.value)}`;
                        once(input.value ?? undefined, setting, Object.hasOwn(reasons, setting) ? reasons[setting] : undefined);
                    }
            }
        },
    };
}
/** The first line of each script: the steps that run it, unless it documents itself. */
export function scriptUses(workflows: Readonly<Record<string, Workflow>>): ReadonlyMap<string, string> {
    const uses = new Map<string, string[]>();
    for (const [file, workflow] of Object.entries(workflows))
        for (const [id, job] of Object.entries(workflow.jobs))
            for (const step of 'steps' in job ? job.steps : [])
                for (const [path] of `${step.run ?? ''} ${String(step.with?.['check-command'] ?? '')}`.matchAll(/\.github\/scripts\/gha-gen\/[a-z0-9-]+\.sh/g)) {
                    const name = step.name?.includes('${{') ? undefined : step.name;
                    const where = file === 'ci.yml' ? `job ${id}` : file;
                    uses.set(path, [...uses.get(path) ?? [], step.with?.['check-command'] === undefined ? `${name ? `"${name}" in ` : ''}${where}` : `the tasks of ${where}`]);
                }
    return new Map([...uses].filter(([, places]) => places.length <= 3).map(([path, places]) => [path, wrap(`Runs as ${list([...new Set(places)])}.`.replace('Runs as the tasks of', 'Runs the tasks of')).map(l => `# ${l}\n`).join('')]));
}
