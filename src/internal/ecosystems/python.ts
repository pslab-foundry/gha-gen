import type { EcosystemModule } from '../../api/configuration.js';
import type { LogicalTask, Operation } from '../../api/task.js';
import { boolean, keys, runnerList, string, strings, token } from '../compiler/input.js';
import { expandVersions } from '../compiler/runtimes.js';
import { artifacts, command, runners, task } from './common.js';
export const pythonModule: EcosystemModule = {
    profiles: ['python-uv'],
    contribute(c) {
        const o = c.options;
        keys(o, ['os', 'versions', 'checkTask', 'testTask', 'coverage', 'coverageTask', 'coverageReportTask', 'coverageHtmlTask', 'coveragePath', 'artifacts'], 'python options');
        const os = runnerList(o['os'], 'python os', runners);
        const versions = expandVersions('python', strings(o['versions'], 'python versions', ['3.11', '3.12', '3.13', '3.14']), 'python versions').map(v => {
            if (!/^3\.\d+(?:\.\d+)?$/.test(v))
                throw new Error(`Invalid Python version ${v}`);
            return v;
        });
        const check = token(string(o['checkTask'], 'checkTask', 'static-checks'), 'checkTask');
        const test = token(string(o['testTask'], 'testTask', 'test'), 'testTask');
        const coverage = boolean(o['coverage'], 'coverage', true);
        const preferred = os.find(r => r.startsWith('ubuntu')) ?? os[0]!;
        const baseline = versions[0]!;
        const setup = [{ name: 'Set up uv', uses: c.action('uv'), with: { 'enable-cache': true, 'cache-dependency-glob': `${c.path === '.' ? '' : c.path + '/'}uv.lock` } }];
        const tasks: LogicalTask[] = [];
        const options = { setup, setupKey: `uv:${c.path}` };
        // Poe runs its tasks through another `uv run`, which would rebuild the environment with the version of .python-version.
        const envFor = (version: string) => ({ UV_PROJECT_ENVIRONMENT: `.venv-ci-${version}`, UV_PYTHON: version });
        const run = (version: string, alias: string, name: string) => command(c, `uv run --locked --python ${version} poe ${alias}`, envFor(version), name);
        // Collected by the task report; pytest honours PYTEST_ADDOPTS whichever Poe task invokes it.
        const tested = (version: string, alias: string, name: string) => command(c, `uv run --locked --python ${version} poe ${alias}`, { ...envFor(version), PYTEST_ADDOPTS: `--junitxml=.gha-gen-junit/${version}.xml` }, name);
        const junit = (version: string) => [`./${c.path === '.' ? '' : c.path + '/'}.gha-gen-junit/${version}.xml`];
        const sync = (version: string) => command(c, `uv sync --locked --python ${version}`, envFor(version), 'Sync');
        tasks.push(task(c, 'build', preferred, 'python', [sync(baseline), run(baseline, check, 'Static checks')], options));
        for (const runner of os)
            for (const version of versions) {
                const primary = runner === preferred && version === baseline;
                const ops: Operation[] = [sync(version)];
                if (primary && coverage) {
                    for (const [key, fallback, name] of [['coverageTask', 'coverage', 'Coverage'], ['coverageReportTask', 'coverage-report', 'Coverage report'], ['coverageHtmlTask', 'coverage-html', 'Coverage HTML']] as const)
                        ops.push((key === 'coverageTask' ? tested : run)(version, token(string(o[key], key, fallback), key), name));
                    ops.push(...artifacts(c, [{ name: `${c.id}_coverage`, paths: [string(o['coveragePath'], 'coveragePath', 'htmlcov')], always: true }]));
                }
                else
                    ops.push(tested(version, test, 'Test'));
                if (primary)
                    ops.push(...artifacts(c, o['artifacts']));
                tasks.push(task(c, 'test', runner, 'python', ops, { ...options, junit: junit(version), platform: true, variant: { family: 'Python', version, kind: 'py', slug: `py${version}`, matrix: { python: version } }, ...(primary && coverage ? { note: 'coverage' } : {}) }));
            }
        return tasks;
    },
};
