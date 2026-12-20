// Naming convention: tasks are stage × component × platform × variant; names state each dimension once, at the
// highest level where it is constant, and leave out what never varies.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parse, stringify } from 'yaml';
import { compile, generateFiles, parseConfiguration } from '../dist/api/index.js';
import { interpolate, simulateGenerated } from './support/simulator.mjs';

const python = strategy => ({
  schemaVersion: 1, profile: 'python-uv',
  options: { os: ['ubuntu-latest', 'windows-latest'], versions: ['3.13', '3.14', '3.15'] },
  execution: { ...(strategy ? { strategy } : {}), expectedFailures: ['test.windows.py3.15'] },
});
const jobsOf = config => parse(generateFiles(config)['.github/workflows/ci.yml']).jobs;
// Names as a branch push shows them (the gate's name depends on the event).
const names = jobs => Object.fromEntries(Object.entries(jobs).map(([id, j]) => [id, j.name.includes('matrix.') ? j.name : interpolate(j.name, { github: { event_name: 'push', event: {} } })]));
const stepNames = job => job.steps.map(s => s.name);

test('task ids are dotted: component, stage, platform and variant, each only when it applies', () => {
  assert.deepEqual(compile(python()).tasks.map(t => t.id), ['build', 'test.ubuntu.py3.13', 'test.ubuntu.py3.14', 'test.ubuntu.py3.15', 'test.windows.py3.13', 'test.windows.py3.14', 'test.windows.py3.15']);
  const acceptance = parseConfiguration(stringify({
    schemaVersion: 1,
    components: {
      jvm: { profile: 'kotlin-jvm', path: 'jvm', options: { os: ['ubuntu-latest'], java: { versions: ['21'] } } },
      py: { profile: 'python-uv', path: 'py', options: { os: ['ubuntu-latest'], versions: ['3.12'] } },
      paper: { profile: 'latex-paper', path: 'paper', options: { documents: [{ id: 'main', root: 'main.tex' }] } },
    },
  }), 'gha.config.yaml');
  assert.deepEqual(compile(acceptance).tasks.map(t => t.id).sort(), ['jvm.build', 'jvm.test.ubuntu.java21', 'paper.build.main', 'py.build', 'py.test.ubuntu.py3.12']);
});

test('sequential jobs: stage first, platform and variant range in the name, steps relative to the job', () => {
  const jobs = jobsOf(python());
  assert.deepEqual(names(jobs), {
    build: 'Build',
    'test-ubuntu': 'Test · Ubuntu 26.04 · Python 3.13–3.15',
    'test-windows': 'Test · Windows 2025 · Python 3.13–3.15',
    gate: 'Gate',
  });
  assert.deepEqual(stepNames(jobs.build), ['Check out', 'Set up uv', 'Sync', 'Static checks', 'Report', 'Upload reports']);
  const ubuntu = stepNames(jobs['test-ubuntu']);
  assert.deepEqual(ubuntu.slice(0, 2), ['Check out', 'Set up uv']);
  for (const step of ['3.13 (coverage) › Sync', '3.13 (coverage) › Coverage', '3.13 (coverage) › Report', '3.14 › Sync', '3.14 › Test', '3.14 › Report', '3.15 › Test'])
    assert.ok(ubuntu.includes(step), `${step} in ${ubuntu.join(' | ')}`);
  assert.ok(stepNames(jobs['test-windows']).includes('3.15 (expected to fail) › Test'));
});

test('matrix jobs: readable cell keys, deviating cells keep their own jobs, steps are plain verbs', () => {
  const jobs = jobsOf(python('matrix'));
  assert.deepEqual(names(jobs), {
    build: 'Build',
    'test-ubuntu': 'Test · Ubuntu 26.04 · Python 3.13 (coverage)',
    'test-windows': 'Test · Windows 2025 · Python 3.15 (expected to fail)',
    test: 'Test · ${{ matrix.platform }} · Python ${{ matrix.python }}',
    gate: 'Gate',
  });
  assert.equal(jobs.test['runs-on'], '${{ matrix.image }}');
  assert.deepEqual(jobs.test.strategy.matrix.include, [
    { platform: 'Ubuntu 26.04', image: 'ubuntu-26.04', python: '3.14', task: 'test.ubuntu.py3.14' },
    { platform: 'Ubuntu 26.04', image: 'ubuntu-26.04', python: '3.15', task: 'test.ubuntu.py3.15' },
    { platform: 'Windows 2025', image: 'windows-2025', python: '3.13', task: 'test.windows.py3.13' },
    { platform: 'Windows 2025', image: 'windows-2025', python: '3.14', task: 'test.windows.py3.14' },
  ]);
  assert.deepEqual(stepNames(jobs.test), ['Check out', 'Set up uv', 'Sync', 'Test', 'Report', 'Upload reports']);
});

test('parallel jobs that share stage and platform are told apart by their variant', () => {
  const ids = Object.keys(jobsOf(python('parallel')));
  for (const id of ['build', 'test-ubuntu-py3-13', 'test-ubuntu-py3-14', 'test-windows-py3-15']) assert.ok(ids.includes(id), `${id} in ${ids}`);
});

test('multi-component repositories name the component after the stage', () => {
  const config = parseConfiguration(stringify({
    schemaVersion: 1,
    release: { provider: 'timestamp', artifact: 'paper_main_pdfs' },
    documentation: { command: 'make docs', path: 'site' },
    components: {
      jvm: { profile: 'kotlin-jvm', path: 'jvm', options: { os: ['ubuntu-latest'], java: { versions: ['21'] } } },
      py: { profile: 'python-uv', path: 'py', options: { os: ['ubuntu-latest', 'windows-latest'], versions: ['3.12', '3.13'] } },
      web: { profile: 'typescript-npm', path: 'web', options: { os: ['ubuntu-latest', 'macos-latest'], versions: ['24'] } },
      paper: { profile: 'latex-paper', path: 'paper', options: { documents: [{ id: 'main', root: 'main.tex' }] } },
    },
  }), 'gha.config.yaml');
  assert.deepEqual(names(jobsOf(config)), {
    'build-jvm': 'Build · jvm',
    'build-paper': 'Build · paper · main',
    'build-py': 'Build · py',
    'test-jvm-ubuntu': 'Test · jvm · Ubuntu 26.04 · Java 21',
    'test-py-ubuntu': 'Test · py · Ubuntu 26.04 · Python 3.12–3.13',
    'test-py-windows': 'Test · py · Windows 2025 · Python 3.12–3.13',
    'test-web-macos': 'Test · web · macOS 26 · Node 24',
    'test-web-ubuntu': 'Test · web · Ubuntu 26.04 · Node 24',
    docs: 'Docs',
    gate: 'Gate',
    release: 'Release',
  });
});

// Each JVM version has its own Gradle setup, so JVM suites never share a job; Kotlin/JS suites do.
test('Kotlin variants: JS on Node, Native, and vendors only when several are used', () => {
  const kotlin = vendors => ({
    schemaVersion: 1, profile: 'kotlin-mpp',
    options: { os: ['ubuntu-latest'], java: { versions: ['17', '21'], ...(vendors ? { vendors } : {}) }, js: { versions: ['22', '24'] }, native: { 'ubuntu-latest': ['linuxX64Test'] } },
  });
  const jobs = names(jobsOf(kotlin()));
  for (const name of ['Build', 'Test · Ubuntu 26.04 · Java 17', 'Test · Ubuntu 26.04 · Java 21', 'Test · Ubuntu 26.04 · JS on Node 22, 24', 'Test · Ubuntu 26.04 · Native'])
    assert.ok(Object.values(jobs).includes(name), `${name} in ${JSON.stringify(jobs)}`);
  assert.ok(Object.values(names(jobsOf(kotlin(['temurin', 'zulu'])))).includes('Test · Ubuntu 26.04 · Java 17 (Zulu)'));
  assert.deepEqual(compile(kotlin(['temurin', 'zulu'])).tasks.map(t => t.id).filter(id => id.includes('java')), ['test.ubuntu.java17', 'test.ubuntu.java17-zulu', 'test.ubuntu.java21', 'test.ubuntu.java21-zulu']);
});

test('the architecture is named only when a platform does not use its usual one', () => {
  const config = os => ({ schemaVersion: 1, profile: 'node-npm', options: { os, versions: ['24'] } });
  assert.ok(Object.values(names(jobsOf(config(['ubuntu-latest', 'windows-latest'])))).includes('Test · Windows 2025 · Node 24'));
  const mixed = Object.values(names(jobsOf(config(['ubuntu-latest', 'windows-11-arm']))));
  assert.ok(mixed.includes('Test · Windows 11 (arm64) · Node 24'), mixed.join(' | '));
  assert.ok(mixed.includes('Test · Ubuntu 26.04 (x64) · Node 24'), mixed.join(' | '));
});

test('the gate summary shows one grid per stage: platforms by variants', () => {
  const failing = 'case "$*" in *"3.14 poe test"*) exit 1;; *"3.15 poe test"*) exit 1;; esac';
  const r = simulateGenerated(generateFiles(python()), { commands: { uv: failing } });
  const summary = r.jobs.gate.summary;
  assert.match(summary, /^## CI ❌/m);
  assert.match(summary, /^\*\*Build\*\* ✅$/m);
  assert.match(summary, /^\*\*Test\*\*$/m);
  assert.match(summary, /^\| *\| Python 3\.13 \| Python 3\.14 \| Python 3\.15 \|$/m);
  assert.match(summary, /^\| Ubuntu 26\.04 \| ✅ \| ❌ \| ❌ \|$/m);
  assert.match(summary, /^\| Windows 2025 \| ✅ \| ❌ \| ⚠️ expected failure \|$/m);
  assert.doesNotMatch(summary, /test\.ubuntu|test-ubuntu/, 'ids stay out of the summary');
});

test('graph clusters jobs by stage and labels them with what the cluster does not say', t => {
  const root = mkdtempSync(join(tmpdir(), 'gha-gen-graph-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(join(root, 'gha.config.yaml'), stringify(python()));
  const r = spawnSync(process.execPath, [fileURLToPath(new URL('../dist/cli.js', import.meta.url)), 'graph', '--root', root], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /subgraph "cluster_test" \{\s*label="Test";/);
  assert.match(r.stdout, /"test-windows" \[label="Windows 2025\\nPython 3\.13–3\.15"\];/);
  assert.match(r.stdout, /"gate" \[label="Gate", shape=diamond\];/);
  assert.match(r.stdout, /"test-ubuntu" -> "gate";/);
});

test('patterns written for the previous task ids get a hint at the new ones', () => {
  assert.throws(() => compile({ ...python(), execution: { expectedFailures: ['project_test_windows-latest_3_15'] } }),
    e => /matches no task/.test(e.message) && /test\.windows\.py3\.15/.test(e.message));
});

test('a stage with a single component leaves the component out of its job names', () => {
  const { workflow } = compile({ schemaVersion: 1, components: {
    lib: { profile: 'kotlin-jvm', options: { os: ['ubuntu-latest'], java: { versions: ['21'] }, tasks: { lint: ['ktlintCheck'] } } },
    e2e: { profile: 'generic', options: { commands: ['make e2e'] } },
  } });
  assert.equal(workflow.jobs['build-lib'].name, 'Build');
  assert.equal(workflow.jobs['test-lib-ubuntu'].name, 'Test · lib · Ubuntu 26.04 · Java 21');
  assert.equal(workflow.jobs['test-e2e'].name, 'Test · e2e');
});
