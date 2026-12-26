#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { resolve, join } from 'node:path';
import { existsSync, readFileSync, readdirSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { stringify } from 'yaml';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
import type { Configuration } from './api/configuration.js';
import { applyChanges, builtinModules, compile, emitYaml, estimateTimeouts, generateFiles, inspectRepository, parseConfiguration, reconcile } from './api/index.js';
import type { HistoricJob } from './api/index.js';
import { configurationFiles } from './internal/configuration/reader.js';
import { detailLevels, mermaid } from './internal/graph/mermaid.js';
import { requireReleaseNode } from './internal/reconciliation/discovery.js';
import { serveUi } from './internal/ui/server.js';
import { describeUses, parseEnvFile, referencedSecrets, stubEnvFile } from './internal/secrets/secrets.js';
const help = `gha-gen <command> [--root DIR] [--config FILE]

init [--profile NAME]  Write a new configuration (gha.config.yaml, or JSON via --config gha.config.json); never overwrite
inspect               Detect candidate profiles and evidence (YAML)
plan                  Print logical-to-physical allocation as YAML
explain               Explain job grouping and dependencies
graph [--detail D]    Print the workflows as a Mermaid flowchart. D lists presets and levels, each optionally
                      prefixed with + or - (default physical): presets logical (stages, workflows) and physical
                      (workflows, stages, jobs); levels stages, workflows, jobs, steps, actions (with their inputs).
                      E.g. --detail physical,+steps,+actions or --detail logical,+jobs.
                      --expand ID,... opens those blocks one level deeper (or closes open ones); a closed
                      block's id is the one on its line of the output
ui [--host H] [--port N]
                      Serve an explorer of the graph, with what-if edits of the configuration that can be
                      saved, and the workflows regenerated (default 127.0.0.1:4173; port 0 picks a free one).
                      --host 0.0.0.0 serves every interface, e.g. on a machine reached over ssh: anyone on
                      its network can then edit the configuration (ssh -L 4173:127.0.0.1:4173 avoids that)
validate [--actionlint] [--zizmor]  Validate compiled workflows
render                Print generated YAML to stdout
diff                  Preview managed-file changes (no writes)
check                 Exit 1 if generated files drift or conflict
generate [--overwrite] Apply managed-file changes, keeping edits of generated files; on conflicting
                      edits, ask whether to overwrite them or cancel (--overwrite: overwrite without asking)
secrets [--file F] [--stub] [--set]
                      Report secrets the workflows use that the repository lacks (needs an authenticated gh);
                      --stub adds them to the env file (default .env), --set uploads the missing ones from it
timeouts [--runs N]   Suggest execution.timeouts from recent successful runs of ci.yml (needs an authenticated gh)

--config defaults to the single existing gha.config.yaml, gha.config.yml or gha.config.json.
--script-width N overrides scripts.width (default 80): one-line commands longer than N by more than a tenth
become scripts under .github/scripts/gha-gen (diff, check, generate and the other commands that generate files).
Configuration is trusted repository YAML (or JSON). Generated workflows are committed.
`;
async function main(): Promise<number> {
    const { positionals, values } = parseArgs({ allowPositionals: true, options: { root: { type: 'string', default: '.' }, config: { type: 'string' }, profile: { type: 'string' }, detail: { type: 'string' }, expand: { type: 'string' }, port: { type: 'string' }, host: { type: 'string', default: '127.0.0.1' }, runs: { type: 'string' }, overwrite: { type: 'boolean' }, 'script-width': { type: 'string' }, file: { type: 'string', default: '.env' }, stub: { type: 'boolean' }, set: { type: 'boolean' }, actionlint: { type: 'boolean' }, zizmor: { type: 'boolean' }, help: { type: 'boolean', short: 'h' }, version: { type: 'boolean', short: 'v' } } });
    if (values.version) {
        console.log((JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
            version: string;
        }).version);
        return 0;
    }
    if (values.help || !positionals.length) {
        console.log(help);
        return 0;
    }
    if (positionals.length !== 1)
        throw new Error('Expected one command');
    const cmd = positionals[0], root = resolve(values.root);
    const existing = configurationFiles.filter(f => existsSync(join(root, f)));
    if (cmd === 'secrets')
        return secrets(root, resolve(root, values.file), { stub: values.stub === true, set: values.set === true });
    if (cmd === 'inspect') {
        process.stdout.write(emitYaml(inspectRepository(root)));
        return 0;
    }
    if (cmd === 'init') {
        const discovery = inspectRepository(root);
        const profiles = discovery.profiles;
        const profile = values.profile ?? (profiles.length === 1 ? profiles[0] : undefined);
        if (!profile)
            throw new Error('Cannot infer one profile; use --profile NAME');
        if (!builtinModules.some(m => m.profiles.includes(profile)))
            throw new Error(`Unknown profile: ${profile}`);
        if (existing.length)
            throw new Error(`Configuration already exists: ${existing.join(', ')}`);
        const configPath = resolve(root, values.config ?? 'gha.config.yaml');
        const options = profile === 'generic' ? { commands: ['echo configure-me'] } : discovery.options[profile];
        const config: Configuration = { schemaVersion: 1, profile, ...(options ? { options } : {}) };
        const text = /\.ya?ml$/i.test(configPath) ? stringify(config) : JSON.stringify(config, null, 2) + '\n';
        parseConfiguration(text, configPath);
        writeFileSync(configPath, text, { flag: 'wx' });
        console.log(`Created ${configPath}; review project-specific options before generation.`);
        return 0;
    }
    if (values.config === undefined && existing.length !== 1)
        throw new Error(existing.length ? `Multiple configuration files (${existing.join(', ')}); choose one with --config` : `No configuration file; expected one of ${configurationFiles.join(', ')}`);
    const configPath = resolve(root, values.config ?? existing[0]!);
    const parsed = parseConfiguration(readFileSync(configPath, 'utf8'), configPath), width = values['script-width'];
    if (width !== undefined && !/^[1-9]\d*$/.test(width))
        throw new Error('--script-width must be a positive integer');
    const config: Configuration = width === undefined ? parsed : { ...parsed, scripts: { ...parsed.scripts, width: Number(width) } };
    if (cmd === 'ui') {
        const port = Number(values.port ?? '4173');
        if (!Number.isInteger(port) || port < 0 || port > 65535)
            throw new Error('--port must be an integer in 0..65535');
        const host = values.host;
        if (!['127.0.0.1', 'localhost', '::1'].includes(host))
            console.error(`warning: serving on ${host}: anyone who can reach it can change ${configPath} and the workflows`);
        serveUi(root, configPath, host, port, url => { console.log(`gha-gen explorer at ${url} (Ctrl+C to stop)`); });
        return 0;
    }
    const compilation = compile(config);
    switch (cmd) {
        case 'render':
            process.stdout.write(emitYaml(compilation.workflow));
            return 0;
        case 'plan':
            process.stdout.write(emitYaml(compilation.plan));
            return 0;
        case 'explain': {
            console.log(`${compilation.tasks.length} logical tasks → ${compilation.plan.jobs.length} validation jobs (${compilation.plan.strategy}); ${Object.keys(compilation.workflow.jobs).length} total workflow jobs.`);
            for (const job of compilation.plan.jobs)
                console.log(`${job.id}: ${job.tasks.map(t => t.id).join(', ')}${job.needs.length ? ' (needs ' + job.needs.join(', ') + ')' : ''}`);
            return 0;
        }
        case 'graph': {
            process.stdout.write(mermaid(compilation, detailLevels(values.detail), new Set(values.expand?.split(',').map(s => s.trim()).filter(Boolean))).text);
            return 0;
        }
        case 'validate': {
            if (values.actionlint || values.zizmor) {
                const dir = mkdtempSync(join(tmpdir(), 'gha-validate-'));
                try {
                    const file = join(dir, 'ci.yml');
                    writeFileSync(file, emitYaml(compilation.workflow));
                    for (const tool of ['actionlint', 'zizmor'] as const)
                        if (values[tool]) {
                            const result = spawnSync(tool, [file], { stdio: 'inherit' });
                            if (result.error)
                                throw result.error;
                            if (result.status !== 0)
                                return 1;
                        }
                }
                finally {
                    rmSync(dir, { recursive: true, force: true });
                }
            }
            console.log('Workflow structural validation passed.');
            return 0;
        }
        case 'timeouts': {
            const count = Number(values.runs ?? '20');
            if (!Number.isInteger(count) || count < 1 || count > 100)
                throw new Error('--runs must be an integer in 1..100');
            // gh fills {owner}/{repo} from the repository's remote.
            const api = (path: string): unknown => {
                const r = spawnSync('gh', ['api', path], { cwd: root, encoding: 'utf8' });
                if (r.error)
                    throw r.error;
                if (r.status !== 0)
                    throw new Error(`gh api ${path} failed: ${r.stderr.trim()}`);
                return JSON.parse(r.stdout);
            };
            const runs = (api(`repos/{owner}/{repo}/actions/workflows/ci.yml/runs?status=success&per_page=${count}`) as { workflow_runs: { id: unknown }[] }).workflow_runs;
            const history = runs.map(run => {
                if (!Number.isInteger(run.id))
                    throw new Error('Unexpected run id from gh');
                return (api(`repos/{owner}/{repo}/actions/runs/${String(run.id)}/jobs?per_page=100`) as { jobs: HistoricJob[] }).jobs;
            });
            const estimates = estimateTimeouts(compilation, history);
            console.log(`# Estimated from ${runs.length} successful runs; jobs with fewer than 3 successful runs, or renamed since, are omitted.`);
            process.stdout.write(stringify({ execution: { timeouts: estimates } }));
            return 0;
        }
        case 'generate':
        case 'diff':
        case 'check': {
            requireReleaseNode(root, config);
            const plan = reconcile(root, generateFiles(config));
            const changed = plan.changes.filter(c => c.kind !== 'unchanged');
            if (cmd === 'generate') {
                const overwrite = values.overwrite === true || (plan.conflicts.length > 0 && await confirmOverwrite(plan.conflicts));
                if (plan.conflicts.length && !overwrite)
                    throw new Error(`Cancelled: edits in ${plan.conflicts.join(', ')} conflict with the regenerated content; reconcile them by hand, or rerun with --overwrite to replace them`);
                applyChanges(plan, { overwrite });
            }
            for (const c of changed) {
                console.log(`${plan.conflicts.includes(c.path) && cmd !== 'generate' ? 'conflict' : c.kind} ${c.path}`);
                if (cmd === 'diff') {
                    if (c.before !== null)
                        console.log('--- previous\n' + c.before);
                    if (c.after !== null)
                        console.log('+++ proposed\n' + c.after);
                }
            }
            if (!changed.length)
                console.log('Generated files are up to date.');
            return cmd === 'check' && changed.length ? 1 : 0;
        }
        default: throw new Error(`Unknown command: ${cmd}`);
    }
}
/** Run gh in the repository, so it targets the repository's remote; fails with gh's own message. */
function gh(root: string, args: readonly string[], input?: string): string {
    const r = spawnSync('gh', args, { cwd: root, encoding: 'utf8', ...(input === undefined ? {} : { input }) });
    if (r.error || r.status !== 0)
        throw new Error(`gh ${args.slice(0, 2).join(' ')} failed: ${(r.stderr || r.error?.message || '').trim()}`);
    return r.stdout;
}
const git = (root: string, args: readonly string[]): number | null => spawnSync('git', args, { cwd: root, encoding: 'utf8' }).status;
/** Report secrets the workflows reference but cannot read; optionally stub them in an env file or upload them from it. */
function secrets(root: string, envFile: string, options: { readonly stub: boolean; readonly set: boolean }): number {
    const dir = join(root, '.github', 'workflows');
    const workflows = Object.fromEntries((existsSync(dir) ? readdirSync(dir) : []).filter(f => /\.ya?ml$/.test(f)).map(f => [f, readFileSync(join(dir, f), 'utf8')]));
    const used = referencedSecrets(workflows);
    const names = (args: readonly string[]): Set<string> => new Set((JSON.parse(gh(root, args)) as { name: string }[]).map(s => s.name));
    const repository = names(['secret', 'list', '--json', 'name']);
    // Listing organization secrets needs access the caller may lack; then none are assumed.
    let organization = new Set<string>();
    try {
        organization = new Set((JSON.parse(gh(root, ['api', 'repos/{owner}/{repo}/actions/organization-secrets'])) as { secrets: { name: string }[] }).secrets.map(s => s.name));
    }
    catch { /* not visible */ }
    const environments = new Map<string, Set<string>>();
    for (const environment of new Set([...used.values()].flat().flatMap(u => u.environment ?? [])))
        try {
            environments.set(environment, names(['secret', 'list', '--env', environment, '--json', 'name']));
        }
        catch {
            environments.set(environment, new Set());
        }
    const where = (secret: string): string | undefined => repository.has(secret) ? 'repository' : organization.has(secret) ? 'organization' : used.get(secret)!.every(u => u.environment && environments.get(u.environment)!.has(secret)) ? `environment ${[...new Set(used.get(secret)!.map(u => u.environment))].join(', ')}` : undefined;
    const missing = new Map([...used].filter(([secret]) => where(secret) === undefined));
    const relative = envFile.startsWith(root + '/') ? envFile.slice(root.length + 1) : envFile;
    if (options.stub) {
        writeFileSync(envFile, stubEnvFile(existsSync(envFile) ? readFileSync(envFile, 'utf8') : null, missing));
        console.log(`Wrote ${missing.size} missing secret(s) to ${relative}; fill in their values, then run gha-gen secrets --set.`);
        if (git(root, ['check-ignore', '-q', relative]) === 1)
            console.error(`warning: ${relative} is not ignored by Git; add it to .gitignore so its values are never committed`);
        return 0;
    }
    const uploaded = new Set<string>();
    if (options.set) {
        if (!existsSync(envFile))
            throw new Error(`No env file ${relative}; create it with gha-gen secrets --stub`);
        if (git(root, ['ls-files', '--error-unmatch', relative]) === 0)
            throw new Error(`${relative} is tracked by Git; remove it from the index before storing secret values in it`);
        const values = parseEnvFile(readFileSync(envFile, 'utf8'));
        for (const secret of missing.keys()) {
            const value = values.get(secret);
            if (!value)
                continue;
            // The value goes through stdin only: never in arguments or output.
            gh(root, ['secret', 'set', secret], value);
            uploaded.add(secret);
        }
    }
    for (const [secret, uses] of used) {
        const location = uploaded.has(secret) ? 'repository, uploaded now' : where(secret);
        console.log(`${location ? 'set    ' : 'missing'}  ${secret}  ${location ? `(${location})` : `used by ${describeUses(uses)}`}`);
    }
    const remaining = [...missing.keys()].filter(s => !uploaded.has(s));
    if (!used.size)
        console.log('The workflows use no secrets.');
    else if (remaining.length)
        console.log(`${remaining.length} secret(s) missing; add them with gha-gen secrets --stub, fill in ${relative}, then gha-gen secrets --set.`);
    return remaining.length ? 1 : 0;
}
/** Ask on a terminal whether to overwrite conflicting edits; elsewhere the answer is no. */
async function confirmOverwrite(conflicts: readonly string[]): Promise<boolean> {
    if (!process.stdin.isTTY || !process.stdout.isTTY)
        return false;
    const prompt = createInterface({ input: process.stdin, output: process.stdout });
    try {
        const answer = await prompt.question(`Your edits to ${conflicts.join(', ')} conflict with the regenerated content.\n[o]verwrite them with the generated content, or [c]ancel? `);
        return /^o(verwrite)?$/i.test(answer.trim());
    }
    finally {
        prompt.close();
    }
}
main().then(code => { process.exitCode = code; }, (e: unknown) => {
    console.error(`gha-gen: ${e instanceof Error ? e.message : String(e)}`);
    process.exitCode = 1;
});
