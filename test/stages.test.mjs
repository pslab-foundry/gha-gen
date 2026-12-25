// Stages: Build (compilation and static checks) runs first; Test suites and the documentation build wait for it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compile, generateFiles } from '../dist/api/index.js';
import { simulateGenerated } from './support/simulator.mjs';

const python = (extra = {}) => ({ schemaVersion: 1, profile: 'python-uv', options: { os: ['ubuntu-latest'], versions: ['3.13', '3.14'], coverage: false }, ...extra });
const component = name => ({ profile: 'python-uv', path: name, options: { os: ['ubuntu-latest'], versions: ['3.13'], coverage: false } });
const pair = (extra = {}) => ({ schemaVersion: 1, components: { one: component('one'), two: component('two'), e2e: { profile: 'generic', options: { commands: ['e2e --all'] } } }, ...extra });

test('static checks are the Build stage, and every Test job and the docs build wait for it', () => {
  const { tasks, workflow } = compile(python({ documentation: { command: 'make docs', path: 'site' } }));
  assert.deepEqual(tasks.map(t => [t.id, t.stage]), [['build', 'build'], ['test.ubuntu.py3.13', 'test'], ['test.ubuntu.py3.14', 'test']]);
  assert.equal(workflow.jobs.build.name, 'Build');
  assert.equal(workflow.jobs.build.needs, undefined);
  for (const [id, job] of Object.entries(workflow.jobs).filter(([id]) => id.startsWith('test') || id === 'docs'))
    assert.deepEqual(job.needs, ['build'], id);
});

test('generic commands belong to Test unless their stage says Build', () => {
  const { tasks } = compile({ schemaVersion: 1, components: { lint: { profile: 'generic', options: { stage: 'build', commands: ['lint --all'] } }, e2e: { profile: 'generic', options: { commands: ['e2e --all'] } } } });
  assert.deepEqual(tasks.map(t => t.id).sort(), ['e2e.test', 'lint.build']);
  assert.throws(() => compile(pair({ components: { x: { profile: 'generic', options: { stage: 'check', commands: ['true'] } } } })), /stage/);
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

test('Test jobs wait for the Build of their own component only; the docs build waits for every Build', () => {
  for (const strategy of ['by-runtime', 'compact', 'matrix']) {
    const { jobs } = compile(pair({ execution: { strategy }, documentation: { command: 'make docs', path: 'site' } })).workflow;
    const needs = name => Object.entries(jobs).find(([id]) => id.startsWith(`test-${name}`))[1].needs;
    assert.deepEqual([needs('one'), needs('two'), needs('e2e')], [['build-one'], ['build-two'], undefined], strategy);
    assert.deepEqual(jobs.docs.needs, ['build-one', 'build-two'], strategy);
  }
});

test('a failed Build skips the Test jobs of its component, not the others, and fails the gate', () => {
  const files = generateFiles(pair());
  const actions = { 'astral-sh/setup-uv': () => ({}) };
  const run = simulateGenerated(files, { event: 'push', ref: 'refs/heads/main', actions, files: { 'one/.keep': '', 'two/.keep': '' }, commands: { uv: 'case "$PWD $*" in */one*static-checks) exit 1;; esac', e2e: 'exit 0' } });
  assert.deepEqual(['build-one', 'test-one-ubuntu', 'build-two', 'test-two-ubuntu', 'test-e2e', 'gate'].map(id => run.jobs[id].result),
    ['failure', 'skipped', 'success', 'success', 'success', 'failure']);
  const green = simulateGenerated(files, { event: 'push', ref: 'refs/heads/main', actions, files: { 'one/.keep': '', 'two/.keep': '' }, commands: { uv: 'exit 0', e2e: 'exit 0' } });
  assert.equal(green.jobs.gate.result, 'success');
});

test('a component may wait for the Build of others it needs, even if Builds do not run first', () => {
  const needing = (needs, extra = {}) => pair({ components: { ...pair().components, e2e: { profile: 'generic', needs, options: { commands: ['e2e --all'] } } }, ...extra });
  const jobs = config => compile(config).workflow.jobs;
  assert.deepEqual(jobs(needing(['one']))['test-e2e'].needs, ['build-one']);
  assert.deepEqual(jobs(needing(['one']))['test-two-ubuntu'].needs, ['build-two'], 'the others are unaffected');
  assert.deepEqual(jobs(needing(['one', 'two'], { execution: { buildFirst: false } }))['test-e2e'].needs, ['build-one', 'build-two']);
  // Its own Build waits as well: it may use what the other builds.
  const chained = pair({ components: { one: component('one'), two: { ...component('two'), needs: ['one'] } } });
  assert.deepEqual(jobs(chained)['build-two'].needs, ['build-one']);
  assert.deepEqual(jobs(chained)['test-two-ubuntu'].needs, ['build-one', 'build-two']);
  assert.match(generateFiles(chained)['.github/workflows/ci.yml'], /# Task: two\.build\.\n {2}# Waits for build-one\b/);
  assert.throws(() => jobs(needing(['three'])), /e2e needs: unknown component three/);
  assert.throws(() => jobs(needing(['e2e'])), /e2e needs: .*itself/);
  assert.throws(() => jobs(pair({ components: { one: component('one'), x: { profile: 'generic', options: { commands: ['true'] } }, y: { profile: 'generic', needs: ['x'], options: { commands: ['true'] } } } })), /y needs: x has no Build/);
  assert.throws(() => jobs(pair({ components: { one: { ...component('one'), needs: ['two'] }, two: { ...component('two'), needs: ['one'] } } })), /cycl/i);
});
