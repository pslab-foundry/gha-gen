// Runtime version sets are expanded against the supported release lines known when generating.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compile, generateFiles } from '../dist/api/index.js';

const unique = xs => [...new Set(xs)];
const node = versions => unique(compile({ schemaVersion: 1, profile: 'node-npm', options: { os: ['ubuntu-latest'], versions } }).tasks
  .flatMap(t => t.operations.flatMap(o => o.steps ?? [])).map(s => s.with?.['node-version']).filter(Boolean));
const python = versions => unique(compile({ schemaVersion: 1, profile: 'python-uv', options: { os: ['ubuntu-latest'], versions } }).tasks
  .filter(t => t.stage === 'test').flatMap(t => t.operations.map(o => /--python (\S+)/.exec(o.command ?? '')?.[1])).filter(Boolean));
const java = versions => unique(compile({ schemaVersion: 1, profile: 'kotlin-jvm', options: { os: ['ubuntu-latest'], java: { versions, ...(versions.some(v => /8|11/.test(v)) ? { strategy: 'toolchains', taskMap: Object.fromEntries(['8', '11', '17', '21', '25', '27'].map(v => [`temurin:${v}`, [`testOn${v}`]])) } : {}) } } }).tasks
  .filter(t => t.variant?.kind === 'java').map(t => t.variant.version));

test('versions run as written: a release line follows its latest release, a full version stays', () => {
  assert.deepEqual(node(['22', '24.10.0']), ['22', '24.10.0']);
  const files = generateFiles({ schemaVersion: 1, profile: 'python-uv', options: { os: ['ubuntu-latest'], versions: ['3.12'], coverage: false },
    documentation: { command: 'true', path: 'site', setup: [{ uses: `actions/setup-node@${'a'.repeat(40)}`, with: { 'node-version': '24' } }] } });
  const text = files['.github/workflows/ci.yml'];
  assert.match(text, /--python 3\.12 poe test/);
  assert.match(text, /node-version: "24"/);
});

test('commands that start uv themselves, as Poe does, keep the version of their suite', () => {
  const { tasks } = compile({ schemaVersion: 1, profile: 'python-uv', options: { os: ['ubuntu-latest'], versions: ['3.12', '3.13'] } });
  const uv = tasks.flatMap(t => t.operations).filter(o => o.command?.startsWith('uv '));
  assert.ok(uv.length);
  for (const o of uv) assert.equal(o.env.UV_PYTHON, /--python (\S+)/.exec(o.command)[1], o.command);
});

test('exact versions are kept as written', () => {
  assert.deepEqual(node(['22', '24.1']), ['22', '24.1']);
  assert.deepEqual(python(['3.12']), ['3.12']);
});

test('open ranges expand to every supported release line from the bound up to the latest', () => {
  assert.deepEqual(node(['>=22']), ['22', '24', '26']);
  assert.deepEqual(node(['>=20.x']), ['22', '24', '26'], 'end-of-life lines are not tested');
  assert.deepEqual(python(['>=3.13']), ['3.13', '3.14', '3.15']);
  assert.deepEqual(python(['>=3.13.x']), ['3.13', '3.14', '3.15']);
  assert.deepEqual(java(['>=21']), ['21', '25', '27']);
});

test('LTS ranges keep only long-term support lines', () => {
  assert.deepEqual(node(['lts>=24']), ['24', '26']);
  assert.deepEqual(java(['lts>=8']), ['8', '11', '17', '21', '25']);
  assert.throws(() => python(['lts>=3.11']), /LTS/);
});

test('ranges combine with exact versions without duplicates; empty or malformed ranges are rejected', () => {
  assert.deepEqual(python(['3.12', '>=3.14', '3.15']), ['3.12', '3.14', '3.15']);
  assert.throws(() => node(['>=99']), />=99/);
  assert.throws(() => node(['>22 <24']), /version/i);
});
