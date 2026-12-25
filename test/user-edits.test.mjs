// Generated files are the user's to edit: regeneration merges their edits with the new output, and asks on conflicts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { stringify } from 'yaml';
import { generateFiles, reconcile, applyChanges } from '../dist/api/index.js';

const workflow = '.github/workflows/ci.yml', lock = '.github/gha-gen.lock.yaml';
const config = { schemaVersion: 1, profile: 'generic', options: { commands: ['echo hello', 'echo world'] } };
const root = t => { const dir = mkdtempSync(join(tmpdir(), 'gha-gen-')); t.after(() => rmSync(dir, { recursive: true, force: true })); return dir; };
const read = (dir, p = workflow) => readFileSync(join(dir, p), 'utf8');
const generated = (dir, c = config) => applyChanges(reconcile(dir, generateFiles(c)));
const extraJob = `  custom-report:
    name: My own report
    runs-on: ubuntu-24.04
    steps:
      - run: echo mine
`;

/** A user edit of every kind: an action version, a command, an added step and an added job. */
function edit(text) {
  const pin = text.match(/uses: (actions\/checkout)@([0-9a-f]{40}) # (\S+)/);
  assert.ok(pin);
  return text
    .replace(`${pin[1]}@${pin[2]} # ${pin[3]}`, `${pin[1]}@${'c'.repeat(40)} # v100.0.0`)
    .replace('run: echo world', 'run: echo world --loudly')
    .replace(/(\n {6}- name: echo hello\n)/, '\n      - name: Warm up\n        run: echo warming up\n$1')
    + extraJob;
}

test('regeneration keeps edited action versions, commands, added steps and added jobs', t => {
  const dir = root(t);
  generated(dir);
  const edited = edit(read(dir));
  writeFileSync(join(dir, workflow), edited);
  assert.ok(reconcile(dir, generateFiles(config)).changes.every(c => c.kind === 'unchanged'), 'unchanged configuration: nothing to do');
  const plan = reconcile(dir, generateFiles({ ...config, name: 'Renamed' }));
  assert.deepEqual(plan.conflicts, []);
  applyChanges(plan);
  const merged = read(dir);
  assert.match(merged, /^name: Renamed$/m, 'the configuration change is applied');
  for (const kept of [`actions/checkout@${'c'.repeat(40)} # v100.0.0`, 'run: echo world --loudly', 'run: echo warming up', 'custom-report:', 'run: echo mine'])
    assert.ok(merged.includes(kept), kept);
  assert.ok(reconcile(dir, generateFiles({ ...config, name: 'Renamed' })).changes.every(c => c.kind === 'unchanged'), 'merged files are up to date');
});

test('edits to generated scripts are kept as well', t => {
  const dir = root(t);
  const multiline = { ...config, options: { commands: ['echo one\necho two'] } };
  generated(dir, multiline);
  const script = Object.keys(generateFiles(multiline)).find(p => p.startsWith('.github/scripts/gha-gen/test-'));
  writeFileSync(join(dir, script), read(dir, script).replace('echo two', 'echo two; echo three'));
  applyChanges(reconcile(dir, generateFiles({ ...multiline, name: 'Renamed' })));
  assert.match(read(dir, script), /echo two; echo three/);
});

test('conflicting edits are reported, written only when overwriting, and leave every file alone otherwise', t => {
  const dir = root(t);
  generated(dir);
  writeFileSync(join(dir, workflow), read(dir).replaceAll('echo hello', 'echo mine'));
  const before = read(dir), lockBefore = read(dir, lock);
  const next = { ...config, options: { commands: ['echo changed', 'echo world'] } };
  const plan = reconcile(dir, generateFiles(next));
  assert.deepEqual(plan.conflicts, [workflow]);
  assert.throws(() => applyChanges(plan), /conflict/i);
  assert.equal(read(dir), before);
  assert.equal(read(dir, lock), lockBefore);
  applyChanges(plan, { overwrite: true });
  assert.match(read(dir), /echo changed/);
  assert.doesNotMatch(read(dir), /echo mine/);
});

test('a generated file the generator drops conflicts when the user edited it', t => {
  const dir = root(t);
  generated(dir);
  writeFileSync(join(dir, workflow), read(dir) + extraJob);
  assert.deepEqual(reconcile(dir, {}).conflicts, [workflow]);
});

test('bot bumps of action versions never conflict with the generator changing its own pin', t => {
  const dir = root(t);
  generated(dir);
  const original = read(dir);
  const pin = original.match(/actions\/checkout@([0-9a-f]{40}) # (\S+)/);
  writeFileSync(join(dir, workflow), original.replaceAll(pin[0], `actions/checkout@${'a'.repeat(40)} # v99.0.0`));
  const plan = reconcile(dir, generateFiles({ ...config, actions: { checkout: `actions/checkout@${'b'.repeat(40)}` } }));
  assert.deepEqual(plan.conflicts, []);
  applyChanges(plan);
  assert.match(read(dir), new RegExp(`actions/checkout@${'b'.repeat(40)}$`, 'm'));
});

test('releases that Renovate bumped in files of gha-gen 2.4 and 2.5 give way to the configured version', t => {
  const dir = root(t), node = v => ({ schemaVersion: 1, profile: 'node-npm', options: { os: ['ubuntu-latest'], versions: [v] } });
  generated(dir, node('22.24.0')); // as those versions resolved `22`
  writeFileSync(join(dir, workflow), read(dir).replaceAll('node-version: 22.24.0', 'node-version: 22.24.1') + extraJob);
  const plan = reconcile(dir, generateFiles(node('22')));
  assert.deepEqual(plan.conflicts, []);
  applyChanges(plan);
  assert.match(read(dir), /node-version: "22"/);
  assert.doesNotMatch(read(dir), /22\.24/);
  assert.match(read(dir), /echo mine/, 'other edits stay');
});

test('scripts generated by earlier versions move to the folder of gha-gen, beside the user\'s own', t => {
  const dir = root(t), long = { ...config, options: { commands: ['echo one\necho two'] } };
  const old = Object.fromEntries(Object.entries(generateFiles(long)).map(([p, text]) => [p.replace('/scripts/gha-gen/', '/scripts/'), text.replaceAll('/scripts/gha-gen/', '/scripts/')]));
  applyChanges(reconcile(dir, old));
  writeFileSync(join(dir, '.github/scripts/mine.sh'), 'echo mine\n');
  const plan = reconcile(dir, generateFiles(long));
  assert.deepEqual(plan.conflicts, []);
  applyChanges(plan);
  assert.deepEqual(readdirSync(join(dir, '.github/scripts')).toSorted(), ['gha-gen', 'mine.sh']);
});

test('Windows line endings in a checkout do not turn into edits', t => {
  const dir = root(t);
  generated(dir);
  writeFileSync(join(dir, workflow), read(dir).replaceAll('\n', '\r\n'));
  const plan = reconcile(dir, generateFiles({ ...config, name: 'Renamed' }));
  assert.deepEqual(plan.conflicts, []);
});

test('the generated header invites edits instead of forbidding them', () => {
  const text = generateFiles(config)[workflow];
  assert.doesNotMatch(text.split('\n')[0], /do not edit/i);
  assert.match(text.split('\n')[0], /edits are kept/i);
});

test('the CLI asks on conflicts; without a terminal it cancels unless --overwrite is given', t => {
  const dir = root(t);
  const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
  const run = (...args) => spawnSync(process.execPath, [cli, ...args, '--root', dir], { encoding: 'utf8' });
  writeFileSync(join(dir, 'gha.config.yaml'), stringify(config));
  assert.equal(run('generate').status, 0);
  writeFileSync(join(dir, workflow), read(dir).replaceAll('echo hello', 'echo mine'));
  writeFileSync(join(dir, 'gha.config.yaml'), stringify({ ...config, options: { commands: ['echo changed', 'echo world'] } }));
  const check = run('check');
  assert.equal(check.status, 1);
  assert.match(check.stdout, /conflict \.github\/workflows\/ci\.yml/);
  const refused = run('generate');
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /--overwrite/);
  assert.match(read(dir), /echo mine/);
  const forced = run('generate', '--overwrite');
  assert.equal(forced.status, 0, forced.stderr);
  assert.match(read(dir), /echo changed/);
});
