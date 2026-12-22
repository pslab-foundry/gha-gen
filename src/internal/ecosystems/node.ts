import type { EcosystemModule, ModuleContext } from '../../api/configuration.js';
import type { LogicalTask, Operation } from '../../api/task.js';
import { keys, path, runnerList, setup, string, strings, token } from '../compiler/input.js';
import { expandVersions } from '../compiler/runtimes.js';
import { artifacts, command, runners, task } from './common.js';
/** Totals of an Istanbul `json-summary` report (c8, nyc, Jest, Vitest), as a Markdown table in the job summary. */
const coverageSummary = `node - "$REPORT" <<'JS'
const fs = require("node:fs");
if (!fs.existsSync(process.argv[2])) { console.log("::warning::No coverage summary at " + process.argv[2] + ": the coverage script must write an Istanbul json-summary report"); process.exit(0); }
const total = JSON.parse(fs.readFileSync(process.argv[2], "utf8")).total;
const rows = ["lines", "statements", "functions", "branches"].map(k => "| " + k[0].toUpperCase() + k.slice(1) + " | " + total[k].pct + " % | " + total[k].covered + " / " + total[k].total + " |");
const out = ["## Coverage", "", "| Metric | Covered | Count |", "| --- | ---: | ---: |", ...rows].join("\\n");
console.log(out); fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, out + "\\n");
JS`;
const script = (c: ModuleContext, name: string, title = name.charAt(0).toUpperCase() + name.slice(1)): Operation => command(c, `npm run ${name}`, undefined, title);
export const nodeModule: EcosystemModule = {
    profiles: ['typescript-npm', 'node-npm'],
    contribute(c) {
        const o = c.options;
        keys(o, ['os', 'versions', 'scripts', 'build', 'coverage', 'coverageReport', 'artifacts', 'setup'], 'npm options');
        const shared = setup(o['setup'], 'npm setup');
        const os = runnerList(o['os'], 'Node os', runners), versions = expandVersions('node', strings(o['versions'], 'Node versions', ['22', '24']), 'Node versions').map(v => {
            if (!/^\d+(?:\.\d+){0,2}$/.test(v))
                throw new Error(`Invalid Node version ${v}`);
            return v;
        });
        const scripts = strings(o['scripts'], 'npm scripts', ['test']).map(s => token(s, 'npm script'));
        const build = strings(o['build'], 'npm build scripts', []).map(s => token(s, 'npm build script'));
        const coverage = o['coverage'] === undefined ? undefined : token(string(o['coverage'], 'npm coverage script'), 'npm coverage script');
        if (coverage && !scripts.includes('test'))
            throw new Error('npm coverage replaces the test script on one cell: scripts must include test');
        const report = path(o['coverageReport'] ?? 'coverage', 'coverageReport');
        const preferred = os.find(r => r.startsWith('ubuntu')) ?? os[0]!, baseline = versions[0]!;
        const prefix = c.path === '.' ? '' : c.path + '/';
        const install = (v: string): Operation[] => [{ kind: 'steps', steps: [{ name: 'Set up Node', uses: c.action('node'), with: { 'node-version': c.version('node', v), cache: 'npm', 'cache-dependency-path': `${prefix}package-lock.json` } }] }, command(c, 'npm ci', undefined, 'Install')];
        const common = { setupKey: `npm:${c.path}`, setup: shared };
        const tasks: LogicalTask[] = build.length ? [task(c, 'build', preferred, 'node', [...install(baseline), ...build.map(s => script(c, s))], common)] : [];
        for (const r of os)
            for (const v of versions) {
                const primary = r === preferred && v === baseline;
                // The measured cell runs the coverage script in place of the test script.
                const ops = [...install(v), ...scripts.map(s => primary && coverage && s === 'test' ? script(c, coverage, 'Coverage') : script(c, s))];
                if (primary && coverage)
                    ops.push(command(c, coverageSummary, { REPORT: `${report}/coverage-summary.json` }, 'Coverage summary'), ...artifacts(c, [{ name: `${c.id}_coverage`, paths: [report], always: true }]));
                if (r === os[0] && v === versions[0])
                    ops.push(...artifacts(c, o['artifacts']));
                tasks.push(task(c, 'test', r, 'node', ops, { ...common, platform: true, variant: { family: 'Node', version: v, kind: 'node', slug: `node${v}`, matrix: { node: v, 'node-version': c.version('node', v) } }, ...(primary && coverage ? { note: 'coverage' } : {}) }));
            }
        return tasks;
    },
};
