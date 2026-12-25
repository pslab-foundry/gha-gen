import type { EcosystemModule, ModuleContext } from '../../api/configuration.js';
import type { LogicalTask } from '../../api/task.js';
import type { Step } from '../../api/workflow.js';
import { choice, keys, object, runnerList, setup, string, strings, token, boolean } from '../compiler/input.js';
import { expandVersions } from '../compiler/runtimes.js';
import { artifacts, command, runners, task } from './common.js';
function gradle(c: ModuleContext, stage: 'build' | 'test', runner: string, family: string, tasks: string[], runtime: string, vendor: string, backend: string, extra: Partial<LogicalTask> = {}, property?: string, excluded: readonly string[] = []): LogicalTask {
    const safe = (t: string) => {
        if (!/^:?[A-Za-z0-9_][A-Za-z0-9_.:-]*$/.test(t))
            throw new Error(`Unsafe Gradle task: ${t}`);
        return t;
    };
    const cmd = './gradlew ' + [...tasks.map(safe), ...excluded.map(t => `-x ${safe(t)}`)].join(' ') + ' --parallel --continue' + (property ? ' ' + property : '');
    const setup: Step[] = backend === 'gradle-direct' ? [{ name: 'Set up Java', uses: c.action('java'), with: { 'java-version': runtime, distribution: vendor } }, { name: 'Set up Gradle', uses: c.action('setup-gradle') }] : [];
    return task(c, stage, runner, family, [command(c, cmd)], { backend, setup, setupKey: `gradle:${c.path}:${runtime}:${vendor}`, backendOptions: { 'java-version': runtime, 'java-distribution': vendor, 'working-directory': c.path }, junit: [`./${c.path === '.' ? '' : c.path + '/'}*build/test-results/*.xml`], ...extra });
}
export const gradleModule: EcosystemModule = {
    profiles: ['kotlin-jvm', 'kotlin-mpp', 'kotlin-mpp-native', 'gradle-plugin'],
    contribute(c) {
        const o = c.options;
        keys(o, ['os', 'runner', 'backend', 'java', 'tasks', 'js', 'native', 'artifacts', 'retryAttempts', 'cache', 'setup'], 'Gradle options');
        const shared = setup(o['setup'], 'Gradle setup');
        const backend = choice(o['backend'], 'Gradle backend', ['danysk', 'direct'] as const, 'danysk') === 'danysk' ? 'gradle-danysk' : 'gradle-direct';
        const os = runnerList(o['os'], 'Gradle os', runners);
        const runner = runnerList([string(o['runner'], 'Gradle runner', 'ubuntu-latest')], 'Gradle runner', [])[0]!;
        const j = object(o['java'] ?? {}, 'java');
        keys(j, ['runtime', 'runtimeVendor', 'versions', 'vendors', 'strategy', 'taskMap', 'extra'], 'java');
        const runtime = token(string(j['runtime'], 'java runtime', '21'), 'java runtime');
        const runtimeVendor = token(string(j['runtimeVendor'], 'java runtime vendor', 'temurin'), 'vendor');
        const versions = expandVersions('java', strings(j['versions'], 'java versions', ['17', '21', '25']), 'java versions').map(v => token(v, 'Java version'));
        const vendors = strings(j['vendors'], 'java vendors', ['temurin']).map(v => token(v, 'Java vendor'));
        // The first vendor is the default; others qualify the id (`java21-zulu`).
        const java = (version: string, vendor: string) => ({ family: 'Java', version, qualifier: vendor, kind: 'java', slug: `java${version}${vendor === vendors[0] ? '' : '-' + vendor}`, matrix: { java: version, vendor } });
        const strategy = choice(j['strategy'], 'java strategy', ['matrix', 'toolchains'] as const, 'matrix');
        const map = object(j['taskMap'] ?? {}, 'java task map');
        const retry = o['retryAttempts'] ?? 2;
        if (typeof retry !== 'number' || !Number.isInteger(retry) || retry < 1 || retry > 5)
            throw new Error('retryAttempts must be 1..5');
        const cache = boolean(o['cache'], 'Gradle cache', true);
        if (backend === 'gradle-direct' && o['retryAttempts'] !== undefined)
            throw new Error('retryAttempts is specific to the DanySK Gradle backend');
        const opts = { 'retries-on-failure': retry, 'enable-cache': cache };
        const t = object(o['tasks'] ?? {}, 'Gradle tasks');
        keys(t, ['build', 'check', 'lint', 'test'], 'Gradle tasks');
        const multiplatform = c.profile.startsWith('kotlin-mpp');
        const js = o['js'] === undefined ? undefined : object(o['js'], 'js'), native = object(o['native'] ?? {}, 'native');
        const nativeTests = native[runner] === undefined ? [] : strings(native[runner], 'native tasks');
        // Kotlin's test compilations: `testClasses`; per target, `jvmTestClasses`, and `linuxX64TestBinaries` for Native.
        const testCode = multiplatform ? ['jvmTestClasses', ...(js ? ['jsTestClasses'] : []), ...nativeTests.filter(n => /^[A-Za-z0-9]+Test$/.test(n)).map(n => `${n}Binaries`)] : ['testClasses'];
        const build = strings(t['build'], 'build', ['assemble', ...testCode], true), check = strings(t['check'], 'check', ['check'], true), lint = strings(t['lint'], 'lint', [], true), tests = strings(t['test'], 'test', [multiplatform ? 'jvmTest' : 'test']);
        const suite = (version: string, vendor: string): string[] => {
            const mapped = map[`${vendor}:${version}`];
            if (mapped !== undefined)
                return strings(mapped, 'task map');
            // By convention, the Gradle runtime runs the plain tests and `<task>Jdk<version>` those of another JDK.
            if (vendor !== vendors[0])
                throw new Error(`Gradle toolchains requires task map entry ${vendor}:${version}`);
            return version === runtime && vendor === runtimeVendor ? tests : tests.map(t => `${t}Jdk${version}`);
        };
        // `check` depends on every test of every target: Build leaves out those the Test stage runs, and keeps the rest.
        const tested = () => [
            ...(strategy === 'toolchains' ? versions.flatMap(v => vendors.flatMap(w => suite(v, w))) : tests),
            // Multiplatform's `check` reaches jsNodeTest directly, not only through jsTest.
            ...(js ? strings(js['tasks'], 'JS tasks', ['jsTest']).flatMap(n => n === 'jsTest' ? [n, 'jsNodeTest'] : [n]) : []),
            ...nativeTests,
        ];
        const results: LogicalTask[] = [];
        const append = (task: LogicalTask) => {
            const own = backend === 'gradle-direct' ? task.setup?.map(s => !cache && s.uses === c.action('setup-gradle') ? { ...s, with: { 'cache-disabled': true } } : s) : task.setup;
            results.push({ ...task, backendOptions: { ...task.backendOptions, ...opts }, setup: [...shared, ...(own ?? [])] });
        };
        if (build.length + check.length + lint.length) {
            const b = gradle(c, 'build', runner, 'gradle', [...new Set([...build, ...check, ...lint])], runtime, runtimeVendor, backend, {}, undefined, t['check'] === undefined ? [...new Set(tested())] : []);
            append({ ...b, operations: [...b.operations, ...artifacts(c, o['artifacts'])] });
        }
        else if (o['artifacts'] !== undefined)
            throw new Error('Gradle artifacts require a build/check/lint task');
        for (const r of os)
            for (const version of versions)
                for (const vendor of vendors) {
                    if (strategy === 'matrix' && Number(version) < 17)
                        throw new Error('Legacy test JVMs require explicit toolchains task map (Gradle runtime >= 17)');
                    append(gradle(c, 'test', r, 'jvm', strategy === 'toolchains' ? suite(version, vendor) : tests, strategy === 'toolchains' ? runtime : version, strategy === 'toolchains' ? runtimeVendor : vendor, backend, { platform: true, variant: java(version, vendor) }));
                }
        if (j['extra'] !== undefined) {
            if (!Array.isArray(j['extra']))
                throw new Error('java.extra must be an array');
            for (const raw of j['extra']) {
                const e = object(raw, 'extra JVM suite');
                keys(e, ['version', 'vendor', 'runtime', 'runtimeVendor', 'tasks', 'properties'], 'extra JVM suite');
                const version = token(string(e['version'], 'extra version'), 'version');
                const vendor = token(string(e['vendor'], 'extra vendor'), 'vendor');
                const extraRuntime = token(string(e['runtime'], 'extra Gradle runtime', runtime), 'runtime');
                const extraVendor = token(string(e['runtimeVendor'], 'extra runtime vendor', runtimeVendor), 'vendor');
                if (Number(extraRuntime) < 17)
                    throw new Error('Gradle runtime must be >= 17 for extra JVM suites');
                const properties = object(e['properties'] ?? {}, 'extra JVM properties');
                const args = Object.entries(properties).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([k, v]) => `-P${token(k, 'property')}=${token(string(v, 'property value'), 'property value')}`).join(' ');
                for (const r of os)
                    append(gradle(c, 'test', r, 'jvm', strings(e['tasks'], 'extra JVM tasks'), extraRuntime, extraVendor, backend, { platform: true, variant: java(version, vendor) }, args));
            }
        }
        if (js) {
            keys(js, ['os', 'versions', 'tasks', 'nodeProperty', 'nodePropertyValue'], 'js');
            const property = token(string(js['nodeProperty'], 'nodeProperty', 'nodeVersion'), 'nodeProperty');
            // A template, since some builds want another form of the version (kt-mpp: `22-latest`).
            const value = string(js['nodePropertyValue'], 'nodePropertyValue', '{version}');
            if (!value.includes('{version}') || !/^[A-Za-z0-9_.{}-]+$/.test(value))
                throw new Error('js.nodePropertyValue must contain {version} and only letters, digits, ".", "_" and "-"');
            for (const r of runnerList(js['os'], 'js os', os))
                for (const v of expandVersions('node', strings(js['versions'], 'Node versions', ['22', '24']), 'js versions').map(v => token(v, 'Node version')))
                    append(gradle(c, 'test', r, 'kotlin-js', strings(js['tasks'], 'JS tasks', ['jsTest']), runtime, runtimeVendor, backend, { platform: true, variant: { family: 'JS on Node', version: v, kind: 'js', slug: `js${v}`, matrix: { node: v } } }, `-P${property}=${value.replaceAll('{version}', v)}`));
        }
        for (const [r, ts] of Object.entries(native)) {
            runnerList([r], 'native runner', []);
            append(gradle(c, 'test', r, 'kotlin-native', strings(ts, 'native tasks'), runtime, runtimeVendor, backend, { platform: true, variant: { family: 'Native', kind: 'native', slug: 'native' } }));
        }
        return results;
    },
};
