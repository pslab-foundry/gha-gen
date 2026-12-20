// Readable workflows: job and step names describe what runs, in words rather than identifiers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compile } from '../dist/api/index.js';
import { referenceConfigs } from './support/configs.mjs';

const jobs = config => compile(config).workflow.jobs;
const single = { schemaVersion: 1, execution: { strategy: 'parallel' } };
const plain = { coverage: false };

test('task-derived job names are words, not identifiers', () => {
  for (const { name, config } of referenceConfigs())
    for (const [id, job] of Object.entries(jobs(config)))
      assert.doesNotMatch(job.name.replace(/\$\{\{[\s\S]*?\}\}/g, ''), /\w_\w/, `${name}/${id}: ${job.name}`);
});

test('job names say which stage, platform and runtime a suite uses', () => {
  const names = config => Object.values(jobs({ ...single, ...config })).map(j => j.name);
  assert.ok(names({ profile: 'python-uv', options: { ...plain, os: ['ubuntu-latest'], versions: ['3.12'] } }).includes('Test · Ubuntu 26.04 · Python 3.12'));
  assert.ok(names({ profile: 'python-uv', options: { os: ['ubuntu-latest'], versions: ['3.12'] } }).includes('Build'));
  assert.ok(names({ profile: 'node-npm', options: { os: ['macos-latest'], versions: ['24'] } }).includes('Test · macOS 26 · Node 24'));
  const gradle = names({ profile: 'kotlin-jvm', options: { os: ['windows-latest'], java: { versions: ['21'] } } });
  assert.ok(gradle.includes('Build (with checks)'), String(gradle));
  assert.ok(gradle.includes('Test · Windows 2025 · Java 21'), String(gradle));
  assert.ok(names({ profile: 'latex-paper', options: { backend: 'latexmk', documents: [{ id: 'main', root: 'main.tex' }] } }).includes('Build · main'));
});

test('grouped jobs name their version range, and steps of single-suite jobs are not prefixed', () => {
  const grouped = Object.values(jobs({ schemaVersion: 1, profile: 'python-uv', options: { os: ['ubuntu-latest'], versions: ['3.12', '3.13'] } }));
  assert.ok(grouped.some(j => j.name === 'Test · Ubuntu 26.04 · Python 3.12–3.13'), grouped.map(j => j.name).join('\n'));
  const steps = grouped.flatMap(j => j.steps.map(s => s.name));
  assert.ok(steps.includes('3.13 › Test'), steps.join('\n'));
  const alone = Object.values(jobs({ ...single, profile: 'generic', options: { commands: ['echo hello'] } }))[0];
  assert.ok(alone.steps.some(s => s.name === 'echo hello'), alone.steps.map(s => s.name).join('\n'));
});
