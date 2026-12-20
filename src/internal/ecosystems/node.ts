import type { EcosystemModule } from '../../api/configuration.js';
import type { Operation } from '../../api/task.js';
import { keys, runnerList, setup, strings, token } from '../compiler/input.js';
import { expandVersions } from '../compiler/runtimes.js';
import { artifacts, command, runners, suffix, task } from './common.js';
export const nodeModule: EcosystemModule = {
    profiles: ['typescript-npm', 'node-npm'],
    contribute(c) {
        const o = c.options;
        keys(o, ['os', 'versions', 'scripts', 'artifacts', 'setup'], 'npm options');
        const shared = setup(o.setup, 'npm setup');
        const os = runnerList(o.os, 'Node os', runners), versions = expandVersions('node', strings(o.versions, 'Node versions', ['22', '24']), 'Node versions').map(v => { if (!/^\d+(?:\.\d+){0,2}$/.test(v))
            throw new Error(`Invalid Node version ${v}`); return v; });
        const scripts = strings(o.scripts, 'npm scripts', ['test']).map(s => token(s, 'npm script'));
        return os.flatMap(r => versions.map(v => {
            const ops: Operation[] = [{ kind: 'steps', steps: [{ name: `Set up Node ${v}`, uses: c.action('node'), with: { 'node-version': v, cache: 'npm', 'cache-dependency-path': `${c.path === '.' ? '' : c.path + '/'}package-lock.json` } }] }, command(c, 'npm ci'), ...scripts.map(s => command(c, `npm run ${s}`))];
            if (r === os[0] && v === versions[0])
                ops.push(...artifacts(c, o.artifacts));
            return task(c, `test_${suffix(r)}_${suffix(v)}`, r, 'node', ops, { setupKey: `npm:${c.path}`, setup: shared, label: `Node ${v} tests on ${r}`, variant: { node: v } });
        }));
    },
};
