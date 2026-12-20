import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compile, generateFiles } from '../dist/api/index.js';
import { simulate, simulateGenerated } from './support/simulator.mjs';

const base = { schemaVersion: 1, profile: 'generic', options: { commands: ['make ci'] }, release: { provider: 'semantic-release' } };

test('superseded pull request runs are cancelled, while branch pushes always complete', () => {
  const { workflow } = compile(base);
  assert.match(workflow.concurrency.group, /github\.workflow/);
  assert.match(workflow.concurrency.group, /github\.event\.pull_request\.number \|\| github\.ref/);
  assert.equal(workflow.concurrency['cancel-in-progress'], "${{ github.event_name == 'pull_request' }}");
  assert.deepEqual(workflow.jobs.release.concurrency, { group: 'release', 'cancel-in-progress': false });
  assert.equal(compile({ ...base, execution: { cancelSuperseded: false } }).workflow.concurrency, undefined);
  assert.throws(() => compile({ ...base, execution: { cancelSuperseded: 'yes' } }), /cancelSuperseded/);
});

test('a time budget bounds every validation job: 1 hour by default, 30 minutes with matrices', () => {
  const { workflow } = compile({ ...base, execution: { timeoutMinutes: 30 } });
  for (const [id, job] of Object.entries(workflow.jobs)) {
    if (id === 'release') assert.equal(job['timeout-minutes'], undefined);
    else if (id !== 'ci-gate') assert.equal(job['timeout-minutes'], 30, id);
  }
  assert.equal(compile(base).workflow.jobs.project_check['timeout-minutes'], 60);
  const matrix = compile({ ...base, execution: { strategy: 'matrix' } }).workflow.jobs;
  for (const [id, job] of Object.entries(matrix))
    if (id !== 'release' && id !== 'ci-gate') assert.equal(job['timeout-minutes'], 30, id);
  assert.equal(compile({ ...base, execution: { strategy: 'matrix', timeoutMinutes: 45 } }).workflow.jobs.project_check['timeout-minutes'], 45);
  for (const bad of [0, 1.5, 361, '30']) assert.throws(() => compile({ ...base, execution: { timeoutMinutes: bad } }), /timeoutMinutes/);
});

test('the gate publishes a digest of every required job result', () => {
  const config = { schemaVersion: 1, execution: { strategy: 'parallel' }, components: { a: { profile: 'generic', options: { commands: ['true'] } }, b: { profile: 'generic', options: { commands: ['false'] } } } };
  const run = simulateGenerated(generateFiles(config), { event: 'pull_request' });
  assert.equal(run.jobs['ci-gate'].result, 'failure');
  assert.match(run.jobs['ci-gate'].summary, /\| Job \| Result \|/);
  assert.match(run.jobs['ci-gate'].summary, /\| a_check \| success \|/);
  assert.match(run.jobs['ci-gate'].summary, /\| b_check \| failure \|/);
});

test('execution.groups pins tasks to named jobs in the generated workflow', () => {
  const config = { schemaVersion: 1, profile: 'python-uv', options: { os: ['ubuntu-latest'], versions: ['3.11', '3.12'], coverage: false }, execution: { strategy: 'parallel', groups: { tests: ['project_test_*'] } } };
  const { workflow, plan } = compile(config);
  assert.deepEqual(plan.jobs.find(j => j.id === 'tests').tasks.map(t => t.id), ['project_test_ubuntu-latest_3_11', 'project_test_ubuntu-latest_3_12']);
  assert.ok(workflow.jobs.tests && workflow.jobs.project_check);
  assert.throws(() => compile({ ...config, execution: { groups: { 'ci-gate': ['project_*'] } } }), /reserved|collides/i);
  assert.throws(() => compile({ ...config, execution: { groups: { tests: 'project_test_*' } } }), /groups/i);
});
