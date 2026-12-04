// Structured per-task reports: every validation job uploads one JSON record per logical task,
// and the gate merges them into a task-level digest.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compile, generateFiles } from '../dist/api/index.js';
import { simulate } from './support/simulator.mjs';

const python = { schemaVersion: 1, profile: 'python-uv', options: { os: ['ubuntu-latest'], versions: ['3.11', '3.12'], coverage: false } };
const run = (config, options = {}) => simulate(generateFiles(config)['.github/workflows/ci.yml'], { files: { gradlew: '#!/usr/bin/env bash\n[[ "$*" != *test17* ]]\n' }, ...options });

test('every validation job uploads its task reports, even after failures', () => {
  const r = run(python, { commands: { uv: 'case "$*" in *"3.11 poe test"*) exit 1;; esac' } });
  const job = Object.keys(r.jobs).find(id => id.startsWith('project_'));
  assert.equal(r.jobs[job].result, 'failure');
  const records = r.artifacts[`gha-gen-reports-${job}`];
  assert.deepEqual(records.sort(), ['project_check.json', 'project_test_ubuntu-latest_3_11.json', 'project_test_ubuntu-latest_3_12.json']);
  for (const [id, j] of Object.entries(compile(python).workflow.jobs)) {
    const upload = j.steps.find(s => s.name === 'Upload task reports');
    if (id.startsWith('project_')) assert.equal(upload?.if, '!cancelled()', id);
    else assert.equal(upload, undefined, id);
  }
});

test('the gate digest lists every logical task with its job and result', () => {
  const r = run(python, { commands: { uv: 'case "$*" in *"3.11 poe test"*) exit 1;; esac' } });
  const summary = r.jobs['ci-gate'].summary;
  assert.match(summary, /\| Task \| Job \| Result \|/);
  assert.match(summary, /\| project_check \| project_check \| success \|/);
  assert.match(summary, /\| project_test_ubuntu-latest_3_11 \| project_check \| failure \|/);
  assert.match(summary, /\| project_test_ubuntu-latest_3_12 \| project_check \| success \|/);
  assert.equal(r.jobs['ci-gate'].result, 'failure');
});

test('grouped Gradle suites report each task individually', () => {
  const config = { schemaVersion: 1, profile: 'kotlin-jvm', options: { os: ['ubuntu-latest'], retryAttempts: 1, java: { versions: ['17', '21'], strategy: 'toolchains', taskMap: { 'temurin:17': ['test17'], 'temurin:21': ['test21'] } }, tasks: { build: [], check: [], lint: [] } } };
  const summary = run(config).jobs['ci-gate'].summary;
  assert.match(summary, /\| project_jvm_ubuntu-latest_temurin_17 \| \S+ \| failure \|/);
  assert.match(summary, /\| project_jvm_ubuntu-latest_temurin_21 \| \S+ \| success \|/);
});

test('a run without task reports (ignored-only push) still passes the gate', () => {
  const config = { ...python, changes: { ignore: ['README.md'] } };
  const compare = `echo '${JSON.stringify({ status: 'ahead', files: [{ filename: 'README.md' }] })}'`;
  const r = run(config, { event: 'push', commands: { gh: compare } });
  assert.equal(r.jobs['ci-gate'].result, 'success');
  assert.doesNotMatch(r.jobs['ci-gate'].summary, /\| Task \|/);
});
