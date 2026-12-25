// Job matrices: `execution.strategy: matrix` folds jobs that differ only in task, runner and runtime version.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse } from 'yaml';
import { compile, generateFiles } from '../dist/api/index.js';

const config = strategy => ({
  schemaVersion: 1,
  // Equal budgets: matrices and other strategies default to different ones.
  execution: { strategy, timeoutMinutes: 30, expectedFailures: ['py.test.windows.py3.14'] },
  components: {
    py: { profile: 'python-uv', path: 'py', options: { os: ['ubuntu-latest', 'windows-latest'], versions: ['3.12', '3.13', '3.14'] } },
    web: { profile: 'node-npm', path: 'web', options: { os: ['ubuntu-latest', 'macos-latest'], versions: ['22', '24'] } },
  },
});
const jobsOf = strategy => parse(generateFiles(config(strategy))['.github/workflows/ci.yml']).jobs;
const owner = strategy => Object.fromEntries(compile(config(strategy)).plan.jobs.flatMap(j => j.tasks.map(t => [t.id, j.id])));
const instantiate = (job, cell) => {
  const { strategy, ...rest } = job;
  return JSON.parse(JSON.stringify(rest).replace(/\$\{\{ matrix\.([\w-]+) \}\}/g, (_, key) => cell[key]));
};

// Cells name their reports after the task, jobs after themselves.
const anonymous = jobs => Object.fromEntries(Object.entries(jobs).map(([id, j]) => [id, { ...j, steps: j.steps.map(s => s.name === 'Upload reports' ? { ...s, with: { ...s.with, name: 'reports' } } : s) }]));

test('each matrix cell runs exactly the job the parallel strategy generates for its task', () => {
  const parallel = anonymous(jobsOf('parallel')), matrix = anonymous(jobsOf('matrix')), alone = owner('parallel'), own = owner('matrix');
  const folded = Object.values(matrix).filter(j => j.strategy?.matrix);
  assert.ok(folded.length >= 2, 'Python and Node tests fold into matrices');
  const covered = [];
  for (const job of folded) {
    assert.equal(job.strategy['fail-fast'], false, 'cells do not cancel each other unless failFast is set');
    for (const cell of job.strategy.matrix.include) {
      assert.ok(Object.hasOwn(alone, cell.task), `cell ${cell.task} names a task`);
      assert.deepEqual(instantiate(job, cell), parallel[alone[cell.task]], cell.task);
      covered.push(cell.task);
    }
  }
  // The coverage cell and the expected failure differ from their siblings and keep their own jobs.
  for (const id of ['py.test.ubuntu.py3.12', 'py.test.windows.py3.14']) {
    assert.ok(!covered.includes(id), id);
    assert.deepEqual(matrix[own[id]], parallel[alone[id]]);
  }
  assert.equal(new Set(covered).size + Object.keys(matrix).filter(k => !matrix[k].strategy).length, Object.keys(parallel).length);
});

test('matrix jobs keep expressions out of fields that cannot evaluate them and out of scripts', () => {
  const files = generateFiles(config('matrix'));
  for (const [id, job] of Object.entries(parse(files['.github/workflows/ci.yml']).jobs)) {
    for (const field of [job.if, job.needs, job.permissions])
      assert.doesNotMatch(JSON.stringify(field ?? ''), /matrix\./, id);
    for (const step of job.steps)
      assert.doesNotMatch(`${step.id ?? ''} ${step.uses ?? ''}`, /matrix\./, `${id}/${step.name}`);
  }
  for (const [path, text] of Object.entries(files))
    if (path.startsWith('.github/scripts/gha-gen/')) assert.doesNotMatch(text, /\$\{\{/, path);
});

test('the gate maps every task to its matrix job', () => {
  const { workflow, plan } = compile(config('matrix'));
  const gate = workflow.jobs['gate'];
  const tasks = JSON.parse(gate.steps.find(s => s.env?.TASKS).env.TASKS);
  assert.equal(Object.keys(tasks).length, plan.jobs.flatMap(j => j.tasks).length);
  for (const [job] of Object.values(tasks)) assert.ok(gate.needs.includes(job), job);
  assert.deepEqual([...new Set(Object.values(tasks).map(([job]) => job))].sort(), plan.jobs.map(j => j.id).sort());
});

test('failFast lets the first failing cell cancel the others', () => {
  const failing = { ...config('matrix'), execution: { strategy: 'matrix', failFast: true } };
  const folded = Object.values(parse(generateFiles(failing)['.github/workflows/ci.yml']).jobs).filter(j => j.strategy);
  assert.ok(folded.length && folded.every(j => j.strategy['fail-fast'] === true));
});

test('sequential by-runtime jobs remain the default', () => {
  assert.deepEqual(jobsOf(undefined), jobsOf('by-runtime'));
  assert.ok(Object.values(jobsOf(undefined)).every(j => !j.strategy));
});

test('a failing cell fails its matrix job and the gate while the other cells run and report', async () => {
  const { simulateGenerated } = await import('./support/simulator.mjs');
  const python = { schemaVersion: 1, profile: 'python-uv', execution: { strategy: 'matrix' }, options: { os: ['ubuntu-latest'], versions: ['3.11', '3.12', '3.13'], coverage: false } };
  const r = simulateGenerated(generateFiles(python), { commands: { uv: 'case "$*" in *"3.12 poe test"*) exit 1;; esac' } });
  const job = Object.values(r.jobs).find(j => j.cells);
  assert.equal(job.cells.length, 3);
  assert.equal(job.result, 'failure');
  const summary = r.jobs['gate'].summary;
  assert.match(summary, /^\| Ubuntu 26\.04 \| ✅ \| ❌ \| ✅ \|$/m);
  assert.equal(r.jobs['gate'].result, 'failure');
});
