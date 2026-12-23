// What the configuration leaves open, gha-gen resolves to the latest release it knows: `22` runs 22.y.z, `3.12` runs
// 3.12.z, and `22.21.1` runs just that. Names and task ids keep what the configuration says.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse } from 'yaml';
import { applyChanges, compile, generateFiles, reconcile } from '../dist/api/index.js';
import { latestReleases, resolveVersion } from '../dist/internal/compiler/runtimes.js';

const node = (versions, extra = {}) => ({ schemaVersion: 1, profile: 'node-npm', options: { os: ['ubuntu-latest'], versions, scripts: ['test'] }, ...extra });
const python = (versions, extra = {}) => ({ schemaVersion: 1, profile: 'python-uv', options: { os: ['ubuntu-latest'], versions, coverage: false }, ...extra });
const steps = config => Object.values(parse(generateFiles(config)['.github/workflows/ci.yml']).jobs).flatMap(j => (j.steps ?? []).map(s => ({ job: j, step: s })));
const nodeVersions = config => steps(config).flatMap(({ step }) => step.with?.['node-version'] === undefined ? [] : [String(step.with['node-version'])]);

test('versions resolve to the latest known release of what they leave open, and stay as written otherwise', () => {
  const latest22 = latestReleases.node['22'], latest312 = latestReleases.python['3.12'];
  assert.match(latest22, /^22\.\d+\.\d+$/);
  assert.match(latest312, /^3\.12\.\d+$/);
  assert.deepEqual(resolveVersion('node', '22'), { exact: latest22, fixed: '22' });
  assert.deepEqual(resolveVersion('python', '3.12'), { exact: latest312, fixed: '3.12' });
  assert.deepEqual(resolveVersion('node', '22.10.3'), { exact: '22.10.3', fixed: '22.10.3' }, 'fully written: nothing left open');
  const minor = latest22.split('.').slice(0, 2).join('.');
  assert.deepEqual(resolveVersion('node', minor), { exact: latest22, fixed: minor }, 'x.y of the latest minor');
  assert.deepEqual(resolveVersion('node', '22.0'), { exact: '22.0', fixed: '22.0' }, 'an older minor the catalog does not know stays as written');
  assert.deepEqual(resolveVersion('node', '99'), { exact: '99', fixed: '99' }, 'an unknown release line stays as written');
  assert.deepEqual(resolveVersion('java', '21'), { exact: '21', fixed: '21' }, 'Java is left to setup-java');
});

test('setup steps run the exact release, while names and task ids keep the release line', () => {
  const config = node(['22', '24']);
  assert.deepEqual(nodeVersions(config).toSorted(), [latestReleases.node['22'], latestReleases.node['24']]);
  const names = steps(config).map(({ job }) => job.name);
  assert.ok(names.some(n => /Node 22\b/.test(n)) && !names.some(n => n.includes(latestReleases.node['22'])), names.join());
  assert.ok(compile(config).tasks.some(t => t.id.endsWith('node22')));
  assert.deepEqual(nodeVersions(node(['22.10.3'])), ['22.10.3']);
  const runs = steps(python(['3.12'])).map(({ step }) => step.run ?? '');
  assert.ok(runs.some(r => r.includes(`--python ${latestReleases.python['3.12']}`)), runs.join('\n'));
  assert.ok(!runs.some(r => /--python 3\.12(?!\.)/.test(r)));
});

test('matrix cells carry the release line and the exact release, and still fold into one job', () => {
  const config = node(['22', '24'], { options: { os: ['ubuntu-latest', 'windows-latest'], versions: ['22', '24'], scripts: ['test'] }, execution: { strategy: 'matrix' } });
  const jobs = Object.values(parse(generateFiles(config)['.github/workflows/ci.yml']).jobs).filter(j => j.strategy?.matrix);
  const include = jobs.flatMap(j => j.strategy.matrix.include);
  assert.ok(include.some(c => c.node === '22' && c['node-version'] === latestReleases.node['22']), JSON.stringify(include));
  const cells = include.filter(c => c.node);
  assert.ok(cells.length >= 3, 'cells of different versions and runners share a job');
  assert.ok(jobs.some(j => j.steps.some(s => s.with?.['node-version'] === '${{ matrix.node-version }}')));
});

test('the compilation records what each resolved version fixes, for the Renovate rules', () => {
  const versions = compile(python(['3.12', '3.13.2'])).versions;
  assert.deepEqual(versions.filter(v => v.runtime === 'python').toSorted((a, b) => a.fixed.localeCompare(b.fixed)),
    [{ runtime: 'python', fixed: '3.12', exact: latestReleases.python['3.12'] }, { runtime: 'python', fixed: '3.13.2', exact: '3.13.2' }]);
});

test('release and publication tools run exact releases too', () => {
  const config = { ...node(['22']), branches: { stable: ['main'] }, release: { provider: 'semantic-release', managed: true, publish: { npmjs: { type: 'npm', component: 'project' } } } };
  const files = generateFiles(config);
  const all = Object.entries(files).filter(([p]) => p.startsWith('.github/workflows/')).flatMap(([, text]) => Object.values(parse(text).jobs).flatMap(j => j.steps ?? []));
  const versions = all.flatMap(s => s.with?.['node-version'] === undefined ? [] : [String(s.with['node-version'])]);
  assert.ok(versions.length > 1);
  for (const v of versions) assert.match(v, /^\d+\.\d+\.\d+$|^\$\{\{/, v);
});

const workflow = '.github/workflows/ci.yml';
/** A generated repository whose workflow Renovate then edits: `from` → `to` in every setup step. */
function bumped(t, config, from, to) {
  const dir = mkdtempSync(join(tmpdir(), 'gha-gen-exact-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  applyChanges(reconcile(dir, generateFiles(config), compile(config).versions));
  const file = join(dir, workflow);
  writeFileSync(file, readFileSync(file, 'utf8').replaceAll(`node-version: ${from}`, `node-version: ${to}`));
  return dir;
}
const regenerate = (dir, config) => {
  const plan = reconcile(dir, generateFiles(config), compile(config).versions);
  assert.deepEqual(plan.conflicts, []);
  applyChanges(plan);
  return nodeVersionsIn(readFileSync(join(dir, workflow), 'utf8'));
};
const nodeVersionsIn = text => [...text.matchAll(/node-version: "?([\d.]+)/g)].map(m => m[1]);

test('regeneration keeps the newer of Renovate\'s release and gha-gen\'s, within what the configuration leaves open', t => {
  const latest = latestReleases.node['22'], newer = latest.replace(/\d+$/, n => String(Number(n) + 7));
  const older = node(['22.20.0']);
  const dir = bumped(t, older, '22.20.0', newer);
  assert.equal(reconcile(dir, generateFiles(older), compile(older).versions).conflicts.length, 0);
  assert.deepEqual(regenerate(dir, node(['22'])), [newer], 'gha-gen moved to its latest, Renovate had a newer one: no conflict, the newer stays');
  assert.deepEqual(regenerate(dir, node(['22'])), [newer], 'and check finds nothing to change');
});

test('regeneration follows the configuration when it fixes a version or changes the release line', t => {
  const latest = latestReleases.node['22'], newer = latest.replace(/\d+$/, n => String(Number(n) + 7));
  const dir = bumped(t, node(['22']), latest, newer);
  assert.deepEqual(regenerate(dir, node(['22'])), [newer], 'Renovate\'s bump survives an unchanged configuration');
  assert.deepEqual(regenerate(dir, node(['22.10.3'])), ['22.10.3'], 'a version written in full wins');
  const again = bumped(t, node(['22']), latest, newer);
  assert.deepEqual(regenerate(again, node(['24'])), [latestReleases.node['24']], 'a new release line wins');
});

const later = (version, part) => version.split('.').map((n, i) => i === part ? String(Number(n) + 7) : i > part ? '0' : n).join('.');

test('a version added or removed beside a bumped release does not stop regeneration from keeping it', t => {
  const latest = latestReleases.node['22'], newer = later(latest, 2);
  for (const strategy of ['parallel', 'compact']) {
    const at = versions => ({ ...node(versions), execution: { strategy } });
    // Renovate and gha-gen both move 22.20.0, while the configuration adds a line.
    const dir = bumped(t, at(['22.20.0']), '22.20.0', newer);
    assert.deepEqual(regenerate(dir, at(['22', '24'])).toSorted(), [newer, latestReleases.node['24']].toSorted(), strategy);
    assert.deepEqual(regenerate(dir, at(['22'])), [newer], strategy);
  }
});

test('regeneration undoes a bump that the configuration no longer allows, even when gha-gen\'s release is unchanged', t => {
  const latest = latestReleases.node['22'];
  assert.deepEqual(regenerate(bumped(t, node(['22']), latest, later(latest, 2)), node([latest])), [latest], 'pinned to the release gha-gen had written');
  assert.deepEqual(regenerate(bumped(t, node(['22']), latest, later(latest, 1)), node([latest.split('.').slice(0, 2).join('.')])), [latest], 'narrowed to its minor line');
});

test('a release shared by an open and a fixed version follows the fixed one', t => {
  const latest = latestReleases.node['22'];
  assert.deepEqual(regenerate(bumped(t, node(['22', latest]), latest, later(latest, 2)), node(['22', latest])), [latest, latest]);
});

/** What Renovate does with a release of `dep`: the settings of the last matching rules win. */
const effective = (rules, dep, value) => Object.assign({}, ...rules.filter(r => r.matchDepNames?.includes(dep) && (!r.matchCurrentValue || new RegExp(r.matchCurrentValue.slice(1, -1)).test(value))));
const renovateRules = config => JSON.parse(generateFiles(config)['.github/renovate.json5'].split('\n').filter(l => !l.startsWith('//')).join('\n')).packageRules;

test('Renovate leaves alone releases gha-gen did not resolve, and gives shared releases the strictest constraint', () => {
  const latest = latestReleases.node['22'], minor = latest.split('.').slice(0, 2).join('.');
  const pinned = { ...node(['22']), options: { ...node(['22']).options, setup: [{ uses: 'actions/setup-node@v6', with: { 'node-version': '20.10.0' } }] } };
  assert.equal(effective(renovateRules(pinned), 'node', '20.10.0').enabled, false, 'a setup step pin');
  assert.equal(effective(renovateRules(pinned), 'node', latest).enabled, true);
  assert.equal(effective(renovateRules(node(['22', latest])), 'node', latest).enabled, false, 'open 22 and fixed 22.y.z share a release');
  assert.equal(effective(renovateRules(node(['22', minor])), 'node', latest).allowedVersions, `/^${minor.replace('.', '\\.')}\\./`, 'open 22 and 22.y share a release');
});

test('setup steps of the configuration run the latest release of what their versions leave open, too', () => {
  const step = (action, key, value) => ({ uses: `actions/${action}@v6`, with: { [key]: value } });
  const setup = [step('setup-node', 'node-version', '22'), step('setup-python', 'python-version', '3.12'), step('setup-node', 'node-version', '20.10.0'), step('setup-node', 'node-version', 'lts/*')];
  const config = { schemaVersion: 1, profile: 'generic', options: { commands: ['true'], setup }, documentation: { command: 'true', path: 'site', setup: [step('setup-python', 'python-version', '3.13')] } };
  const compiled = compile(config);
  const withs = Object.values(compiled.workflow.jobs).flatMap(j => j.steps ?? []).map(s => s.with ?? {});
  const values = key => withs.map(w => w[key]).filter(Boolean);
  assert.deepEqual(values('node-version'), [latestReleases.node['22'], '20.10.0', 'lts/*'], 'versions written in full, and aliases, stay');
  assert.deepEqual(values('python-version').toSorted(), [latestReleases.python['3.12'], latestReleases.python['3.13']].toSorted());
  assert.ok(compiled.versions.some(v => v.runtime === 'node' && v.fixed === '22' && v.exact === latestReleases.node['22']), 'recorded for Renovate');
});
