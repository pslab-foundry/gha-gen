// Readable workflows: job and step names describe what runs, in words rather than identifiers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compile } from '../dist/api/index.js';
import { referenceConfigs } from './support/configs.mjs';

const jobs = config => compile(config).workflow.jobs;
const single = { schemaVersion: 1, execution: { strategy: 'parallel' } };

test('task-derived job names are words, not identifiers', () => {
  for (const { name, config } of referenceConfigs())
    for (const [id, job] of Object.entries(jobs(config)))
      assert.doesNotMatch(job.name, /\w_\w/, `${name}/${id}: ${job.name}`);
});

test('job names say which runtime, version and runner a suite uses', () => {
  const names = config => Object.values(jobs({ ...single, ...config })).map(j => j.name);
  assert.ok(names({ profile: 'python-uv', options: { os: ['ubuntu-latest'], versions: ['3.12'] } }).includes('project: Python 3.12 tests on ubuntu-latest'));
  assert.ok(names({ profile: 'python-uv', options: { os: ['ubuntu-latest'], versions: ['3.12'] } }).includes('project: static checks'));
  assert.ok(names({ profile: 'node-npm', options: { os: ['macos-latest'], versions: ['24'] } }).includes('project: Node 24 tests on macos-latest'));
  const gradle = names({ profile: 'kotlin-jvm', options: { os: ['windows-latest'], java: { versions: ['21'] } } });
  assert.ok(gradle.includes('project: build and checks'), String(gradle));
  assert.ok(gradle.includes('project: Java 21 (temurin) tests on windows-latest'), String(gradle));
  assert.ok(names({ profile: 'latex-paper', options: { backend: 'latexmk', documents: [{ id: 'main', root: 'main.tex' }] } }).includes('project: compile main'));
});

test('grouped jobs list their suites, and steps of single-suite jobs are not prefixed', () => {
  const grouped = Object.values(jobs({ schemaVersion: 1, profile: 'python-uv', options: { os: ['ubuntu-latest'], versions: ['3.12', '3.13'] } }));
  assert.ok(grouped.some(j => j.name === 'project: static checks, Python 3.12 tests, Python 3.13 tests on ubuntu-latest'), grouped.map(j => j.name).join('\n'));
  const steps = grouped.flatMap(j => j.steps.map(s => s.name));
  assert.ok(steps.some(n => n.startsWith('Python 3.13 tests: uv run')), steps.join('\n'));
  const alone = Object.values(jobs({ ...single, profile: 'generic', options: { commands: ['echo hello'] } }))[0];
  assert.ok(alone.steps.some(s => s.name === 'echo hello'), alone.steps.map(s => s.name).join('\n'));
});

test('automatic groups are identified by their shared task id prefix and runner', () => {
  const ids = Object.keys(jobs({ schemaVersion: 1, profile: 'python-uv', options: { os: ['ubuntu-latest', 'windows-latest'], versions: ['3.12', '3.13'] } }));
  assert.ok(ids.includes('project_ubuntu-latest') && ids.includes('project_test_windows-latest'), String(ids));
});
