// Runtime version sets are expanded against the supported release lines known when generating.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compile } from '../dist/api/index.js';

const unique = xs => [...new Set(xs)];
// The release lines tested: setup steps run the latest release of each (see exact-versions.test.mjs).
const lines = (profile, kind, options) => unique(compile({ schemaVersion: 1, profile, options: { os: ['ubuntu-latest'], ...options } }).tasks
  .filter(t => t.variant?.kind === kind).map(t => t.variant.version));
const node = versions => lines('node-npm', 'node', { versions });
const python = versions => lines('python-uv', 'py', { versions });
const java = versions => unique(compile({ schemaVersion: 1, profile: 'kotlin-jvm', options: { os: ['ubuntu-latest'], java: { versions, ...(versions.some(v => /8|11/.test(v)) ? { strategy: 'toolchains', taskMap: Object.fromEntries(['8', '11', '17', '21', '25', '27'].map(v => [`temurin:${v}`, [`testOn${v}`]])) } : {}) } } }).tasks
  .filter(t => t.variant?.kind === 'java').map(t => t.variant.version));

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
