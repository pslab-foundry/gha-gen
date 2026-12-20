import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compile, generateFiles } from '../dist/api/index.js';
import { simulate, simulateGenerated } from './support/simulator.mjs';

const base = { schemaVersion: 1, profile: 'generic', options: { commands: ['make ci'] }, release: { provider: 'semantic-release' } };

test('superseded runs are cancelled, while delivering branch pushes always complete (see pull-requests.test)', () => {
  const { workflow } = compile(base);
  assert.match(workflow.concurrency.group, /github\.workflow/);
  assert.match(workflow.concurrency.group, /github\.event\.pull_request\.number \|\| github\.ref/);
  assert.match(workflow.concurrency['cancel-in-progress'], /^\$\{\{ github\.event_name == 'pull_request' \|\| /);
  assert.deepEqual(workflow.jobs.release.concurrency, { group: 'release', 'cancel-in-progress': false });
  assert.equal(compile({ ...base, execution: { cancelSuperseded: false } }).workflow.concurrency, undefined);
  assert.throws(() => compile({ ...base, execution: { cancelSuperseded: 'yes' } }), /cancelSuperseded/);
});

test('a time budget bounds every validation job: 1 hour by default, 30 minutes with matrices', () => {
  const { workflow } = compile({ ...base, execution: { timeoutMinutes: 30 } });
  for (const [id, job] of Object.entries(workflow.jobs)) {
    if (id === 'release') assert.equal(job['timeout-minutes'], undefined);
    else if (id !== 'gate') assert.equal(job['timeout-minutes'], 30, id);
  }
  assert.equal(compile(base).workflow.jobs.check['timeout-minutes'], 60);
  const matrix = compile({ ...base, execution: { strategy: 'matrix' } }).workflow.jobs;
  for (const [id, job] of Object.entries(matrix))
    if (id !== 'release' && id !== 'gate') assert.equal(job['timeout-minutes'], 30, id);
  assert.equal(compile({ ...base, execution: { strategy: 'matrix', timeoutMinutes: 45 } }).workflow.jobs.check['timeout-minutes'], 45);
  for (const bad of [0, 1.5, 361, '30']) assert.throws(() => compile({ ...base, execution: { timeoutMinutes: bad } }), /timeoutMinutes/);
});

test('the gate publishes a digest of every required job result', () => {
  const config = { schemaVersion: 1, execution: { strategy: 'parallel' }, components: { a: { profile: 'generic', options: { commands: ['true'] } }, b: { profile: 'generic', options: { commands: ['false'] } } } };
  const run = simulateGenerated(generateFiles(config), { event: 'pull_request' });
  assert.equal(run.jobs['gate'].result, 'failure');
  assert.match(run.jobs['gate'].summary, /^\*\*Check\*\*$/m);
  assert.match(run.jobs['gate'].summary, /^\| a \| ✅ \|$/m);
  assert.match(run.jobs['gate'].summary, /^\| b \| ❌ \|$/m);
});

test('execution.groups pins tasks to named jobs in the generated workflow', () => {
  const config = { schemaVersion: 1, profile: 'python-uv', options: { os: ['ubuntu-latest'], versions: ['3.11', '3.12'], coverage: false }, execution: { strategy: 'parallel', groups: { tests: ['test.*'] } } };
  const { workflow, plan } = compile(config);
  assert.deepEqual(plan.jobs.find(j => j.id === 'tests').tasks.map(t => t.id), ['test.ubuntu.py3.11', 'test.ubuntu.py3.12']);
  assert.ok(workflow.jobs.tests && workflow.jobs.check);
  assert.throws(() => compile({ ...config, execution: { groups: { 'gate': ['test.*'] } } }), /reserved|collides/i);
  assert.throws(() => compile({ ...config, execution: { groups: { tests: 'test.*' } } }), /groups/i);
});
