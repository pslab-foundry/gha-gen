// Stages: Build (compilation and static checks) runs first; Test suites and the documentation build wait for it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compile, generateFiles } from '../dist/api/index.js';
import { simulateGenerated } from './support/simulator.mjs';

const python = (extra = {}) => ({ schemaVersion: 1, profile: 'python-uv', options: { os: ['ubuntu-latest'], versions: ['3.13', '3.14'], coverage: false }, ...extra });
const generic = (extra = {}) => ({
  schemaVersion: 1,
  components: {
    lint: { profile: 'generic', options: { stage: 'build', commands: ['lint --all'] } },
    e2e: { profile: 'generic', options: { commands: ['e2e --all'] } },
  },
  ...extra,
});

test('static checks are the Build stage, and every Test job and the docs build wait for it', () => {
  const { tasks, workflow } = compile(python({ documentation: { command: 'make docs', path: 'site' } }));
  assert.deepEqual(tasks.map(t => [t.id, t.stage]), [['build', 'build'], ['test.ubuntu.py3.13', 'test'], ['test.ubuntu.py3.14', 'test']]);
  assert.equal(workflow.jobs.build.name, 'Build');
  assert.equal(workflow.jobs.build.needs, undefined);
  for (const [id, job] of Object.entries(workflow.jobs).filter(([id]) => id.startsWith('test') || id === 'docs'))
    assert.deepEqual(job.needs, ['build'], id);
});

test('generic commands belong to Test unless their stage says Build', () => {
  const { tasks, workflow } = compile(generic());
  assert.deepEqual(tasks.map(t => t.id).sort(), ['e2e.test', 'lint.build']);
  assert.deepEqual(workflow.jobs['test-e2e'].needs, ['build-lint']);
  assert.throws(() => compile(generic({ components: { x: { profile: 'generic', options: { stage: 'check', commands: ['true'] } } } })), /stage/);
});

test('buildFirst false runs every validation job at once', () => {
  const { workflow } = compile(python({ execution: { buildFirst: false } }));
  for (const [id, job] of Object.entries(workflow.jobs).filter(([id]) => id !== 'gate'))
    assert.equal(job.needs, undefined, id);
});

test('without Build tasks, nothing waits', () => {
  const { workflow } = compile({ schemaVersion: 1, profile: 'node-npm', options: { os: ['ubuntu-latest'], versions: ['24'] } });
  for (const [id, job] of Object.entries(workflow.jobs).filter(([id]) => id !== 'gate'))
    assert.equal(job.needs, undefined, id);
});

test('a failed Build skips the Test jobs and fails the gate', () => {
  const run = simulateGenerated(generateFiles(generic()), { event: 'push', ref: 'refs/heads/main', commands: { lint: 'exit 1', e2e: 'exit 0' } });
  assert.equal(run.jobs['build-lint'].result, 'failure');
  assert.equal(run.jobs['test-e2e'].result, 'skipped');
  assert.ok(!run.calls.some(c => c.startsWith('e2e')), run.calls.join('\n'));
  assert.equal(run.jobs.gate.result, 'failure');
  const green = simulateGenerated(generateFiles(generic()), { event: 'push', ref: 'refs/heads/main', commands: { lint: 'exit 0', e2e: 'exit 0' } });
  assert.equal(green.jobs['test-e2e'].result, 'success');
  assert.equal(green.jobs.gate.result, 'success');
});
