import type { EcosystemModule } from '../../api/configuration.js';
import type { LogicalTask, Operation } from '../../api/task.js';
import { boolean, keys, runnerList, string, strings, token } from '../compiler/input.js';
import { expandVersions } from '../compiler/runtimes.js';
import { artifacts, command, runners, suffix, task } from './common.js';
export const pythonModule: EcosystemModule = {
    profiles: ['python-uv'],
    contribute(c) {
        const o = c.options;
        keys(o, ['os', 'versions', 'checkTask', 'testTask', 'coverage', 'coverageTask', 'coverageReportTask', 'coverageHtmlTask', 'coveragePath', 'artifacts'], 'python options');
        const os = runnerList(o.os, 'python os', runners);
        const versions = expandVersions('python', strings(o.versions, 'python versions', ['3.11', '3.12', '3.13', '3.14']), 'python versions').map(v => { if (!/^3\.\d+(?:\.\d+)?$/.test(v))
            throw new Error(`Invalid Python version ${v}`); return v; });
        const check = token(string(o.checkTask, 'checkTask', 'static-checks'), 'checkTask');
        const test = token(string(o.testTask, 'testTask', 'test'), 'testTask');
        const coverage = boolean(o.coverage, 'coverage', true);
        const preferred = os.find(r => r.startsWith('ubuntu')) ?? os[0]!;
        const baseline = versions[0]!;
        const setup = [{ name: 'Install uv', uses: c.action('uv'), with: { 'enable-cache': true, 'cache-dependency-glob': `${c.path === '.' ? '' : c.path + '/'}uv.lock` } }];
        const tasks: LogicalTask[] = [];
        const options = { setup, setupKey: `uv:${c.path}` };
        const envFor = (version: string) => ({ UV_PROJECT_ENVIRONMENT: `.venv-ci-${version}` });
        const run = (version: string, alias: string) => command(c, `uv run --locked --python ${version} poe ${alias}`, envFor(version));
        // Collected by the task report; pytest honours PYTEST_ADDOPTS whichever Poe task invokes it.
        const tested = (version: string, alias: string) => command(c, `uv run --locked --python ${version} poe ${alias}`, { ...envFor(version), PYTEST_ADDOPTS: `--junitxml=.gha-gen-junit/${version}.xml` });
        const junit = [`./${c.path === '.' ? '' : c.path + '/'}.gha-gen-junit/*.xml`];
        const sync = (version: string) => command(c, `uv sync --locked --python ${version}`, envFor(version));
        tasks.push(task(c, 'check', preferred, 'python', [sync(baseline), run(baseline, check)], { ...options, label: 'static checks' }));
        for (const runner of os)
            for (const version of versions) {
                const primary = runner === preferred && version === baseline;
                const ops: Operation[] = [sync(version)];
                if (primary && coverage) {
                    for (const [key, fallback] of [['coverageTask', 'coverage'], ['coverageReportTask', 'coverage-report'], ['coverageHtmlTask', 'coverage-html']] as const)
                        ops.push(tested(version, token(string(o[key], key, fallback), key)));
                    ops.push(...artifacts(c, [{ name: `${c.id}_coverage`, paths: [string(o.coveragePath, 'coveragePath', 'htmlcov')], always: true }]));
                }
                else
                    ops.push(tested(version, test));
                if (primary)
                    ops.push(...artifacts(c, o.artifacts));
                tasks.push(task(c, `test_${suffix(runner)}_${suffix(version)}`, runner, 'python', ops, { ...options, junit, label: `Python ${version} tests on ${runner}`, variant: { python: version } }));
            }
        return tasks;
    },
};
