// Known-to-fail combinations keep running: their failure is expected, and a pass is reported without blocking.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compile, generateFiles } from '../dist/api/index.js';
import { simulate } from './support/simulator.mjs';

const python = { schemaVersion: 1, profile: 'python-uv', options: { os: ['ubuntu-latest'], versions: ['3.11', '3.12'], coverage: false }, execution: { failFast: true, expectedFailures: ['project_test_*_3_11'] } };
const run = (config, options = {}) => simulate(generateFiles(config)['.github/workflows/ci.yml'], { files: { gradlew: '#!/usr/bin/env bash\n[[ "$*" != *test17* ]]\n' }, ...options });
const failing311 = { uv: 'case "$*" in *"3.11 poe test"*) exit 1;; esac' };

test('an expected failure neither fails its job nor stops later tasks, and is reported as such', () => {
  const r = run(python, { commands: failing311 });
  const summary = r.jobs['ci-gate'].summary;
  assert.match(summary, /\| project_test_ubuntu-latest_3_11 \| \S+ \| expected-failure \|/);
  assert.match(summary, /\| project_test_ubuntu-latest_3_12 \| \S+ \| success \|/);
  assert.equal(r.jobs['ci-gate'].result, 'success');
  assert.ok(Object.values(r.jobs).every(j => j.result === 'success'));
});

test('an expected failure that passes is flagged with a warning but does not block', () => {
  const r = run(python, { commands: { uv: 'true' } });
  assert.match(r.jobs['ci-gate'].summary, /\| project_test_ubuntu-latest_3_11 \| \S+ \| unexpected-pass \|/);
  const logs = Object.values(r.jobs).flatMap(j => j.steps.map(s => s.log)).join('\n');
  assert.match(logs, /::warning[^\n]*project_test_ubuntu-latest_3_11[^\n]*expectedFailures/);
  assert.equal(r.jobs['ci-gate'].result, 'success');
});

test('other failures in the same job still fail it', () => {
  const r = run(python, { commands: { uv: 'case "$*" in *"poe test"*) exit 1;; esac' } });
  assert.match(r.jobs['ci-gate'].summary, /\| project_test_ubuntu-latest_3_12 \| \S+ \| failure \|/);
  assert.equal(r.jobs['ci-gate'].result, 'failure');
});

test('grouped Gradle suites honour expected failures', () => {
  const config = { schemaVersion: 1, profile: 'kotlin-jvm', options: { os: ['ubuntu-latest'], retryAttempts: 1, java: { versions: ['17', '21'], strategy: 'toolchains', taskMap: { 'temurin:17': ['test17'], 'temurin:21': ['test21'] } }, tasks: { build: [], check: [], lint: [] } }, execution: { expectedFailures: ['*temurin_17'] } };
  const r = run(config);
  assert.match(r.jobs['ci-gate'].summary, /\| project_jvm_ubuntu-latest_temurin_17 \| \S+ \| expected-failure \|/);
  assert.equal(r.jobs['ci-gate'].result, 'success');
});

test('expected failure patterns must match a validation task', () => {
  assert.throws(() => compile({ ...python, execution: { expectedFailures: ['nothing_*'] } }), /nothing_\*/);
  assert.throws(() => compile({ ...python, execution: { expectedFailures: 'project_*' } }), /expectedFailures/);
});
