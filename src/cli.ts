#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { resolve, join } from 'node:path';
import { existsSync, readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { stringify } from 'yaml';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import type { Configuration } from './api/configuration.js';
import { applyChanges, builtinModules, compile, emitYaml, generateFiles, inspectRepository, parseConfiguration, reconcile } from './api/index.js';
import { configurationFiles } from './internal/configuration/reader.js';
const help = `gha-gen <command> [--root DIR] [--config FILE]

init [--profile NAME]  Write a new configuration (gha.config.json, or YAML via --config gha.config.yaml); never overwrite
inspect               Detect candidate profiles and evidence
plan                  Print logical-to-physical allocation as JSON
explain               Explain job grouping and dependencies
graph                 Export the physical workflow graph (DOT)
validate [--actionlint] [--zizmor]  Validate compiled workflows
render                Print generated YAML to stdout
diff                  Preview managed-file changes (no writes)
check                 Exit 1 if generated files drift or conflict
generate              Apply safe managed-file changes

--config defaults to the single existing gha.config.yaml, gha.config.yml or gha.config.json.
Configuration is trusted repository YAML or JSON. Generated workflows are committed.
`;
function main(): number {
    const { positionals, values } = parseArgs({ allowPositionals: true, options: { root: { type: 'string', default: '.' }, config: { type: 'string' }, profile: { type: 'string' }, actionlint: { type: 'boolean' }, zizmor: { type: 'boolean' }, help: { type: 'boolean', short: 'h' }, version: { type: 'boolean', short: 'v' } } });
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
    const cmd = positionals[0], root = resolve(values.root!);
    const existing = configurationFiles.filter(f => existsSync(join(root, f)));
    if (cmd === 'inspect') {
        console.log(JSON.stringify(inspectRepository(root), null, 2));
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
        const configPath = resolve(root, values.config ?? 'gha.config.json');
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
    const config = parseConfiguration(readFileSync(configPath, 'utf8'), configPath);
    const compilation = compile(config);
    switch (cmd) {
        case 'render':
            process.stdout.write(emitYaml(compilation.workflow));
            return 0;
        case 'plan':
            console.log(JSON.stringify(compilation.plan, null, 2));
            return 0;
        case 'explain': {
            console.log(`${compilation.tasks.length} logical tasks → ${compilation.plan.jobs.length} validation jobs (${compilation.plan.strategy}); ${Object.keys(compilation.workflow.jobs).length} total workflow jobs.`);
            for (const job of compilation.plan.jobs)
                console.log(`${job.id}: ${job.tasks.map(t => t.id).join(', ')}${job.needs.length ? ' (needs ' + job.needs.join(', ') + ')' : ''}`);
            return 0;
        }
        case 'graph': {
            console.log('digraph workflow {');
            for (const [id, job] of Object.entries(compilation.workflow.jobs)) {
                console.log(`  ${JSON.stringify(id)};`);
                for (const n of job.needs ?? [])
                    console.log(`  ${JSON.stringify(n)} -> ${JSON.stringify(id)};`);
            }
            console.log('}');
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
        case 'generate':
        case 'diff':
        case 'check': {
            const plan = reconcile(root, generateFiles(config));
            const changed = plan.changes.filter(c => c.kind !== 'unchanged');
            if (cmd === 'generate')
                applyChanges(plan);
            for (const c of changed) {
                console.log(`${c.kind} ${c.path}`);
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
try {
    process.exitCode = main();
}
catch (e) {
    console.error(`gha-gen: ${e instanceof Error ? e.message : String(e)}`);
    process.exitCode = 1;
}
