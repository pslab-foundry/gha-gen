// Timeouts: per-job budgets in configuration, estimated from the durations of past successful runs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, chmodSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { compile, estimateTimeouts } from '../dist/api/index.js';

const config = { schemaVersion: 1, profile: 'python-uv', options: { os: ['ubuntu-latest', 'windows-latest'], versions: ['3.12'], coverage: false }, execution: { strategy: 'parallel' } };
const at = minutes => new Date(Date.UTC(2026, 11, 1, 0, minutes)).toISOString();
const job = (name, minutes, conclusion = 'success') => ({ name, started_at: at(0), completed_at: at(minutes), conclusion });

// The gh stub is a bash script, which Windows cannot run as a command; the code under test is platform-neutral.
const ghStub = { skip: process.platform === 'win32' && 'gh is stubbed with a bash script' };

test('execution.timeouts sets per-job budgets by job id pattern over timeoutMinutes', () => {
  const jobs = compile({ ...config, execution: { ...config.execution, timeoutMinutes: 20, timeouts: { 'test-windows*': 40 } } }).workflow.jobs;
  assert.equal(jobs['test-windows']['timeout-minutes'], 40);
  assert.equal(jobs['test-ubuntu']['timeout-minutes'], 20);
  const only = compile({ ...config, execution: { ...config.execution, timeouts: { build: 7 } } }).workflow.jobs;
  assert.equal(only.build['timeout-minutes'], 7);
  assert.equal(only['test-ubuntu']['timeout-minutes'], 60);
  for (const timeouts of [{ 'nothing*': 5 }, { build: 0 }, { build: '5' }])
    assert.throws(() => compile({ ...config, execution: { ...config.execution, timeouts } }), /timeouts/);
});

const delivering = { ...config, components: { web: { profile: 'node-npm', options: { os: ['ubuntu-latest'], versions: ['24'] } } }, profile: undefined, options: undefined, execution: undefined,
  changes: { ignore: ['README.md'] }, documentation: { command: 'true', path: 'site', pages: true },
  release: { provider: 'semantic-release', managed: true, dryRun: true, publish: { npmjs: { type: 'npm', component: 'web' }, custom: { type: 'command', command: 'true' } } } };

test('every job of every generated workflow has a time budget: GitHub gives six hours to those without', () => {
  const { workflow, workflows } = compile(JSON.parse(JSON.stringify(delivering)));
  // Jobs calling a publication workflow take no timeout: the called job has its own.
  const bounded = [workflow, ...Object.values(workflows)].flatMap(w => Object.entries(w.jobs)).filter(([, job]) => !job.uses);
  for (const [id, job] of bounded) assert.ok(job['timeout-minutes'] >= 1, id);
  const minutes = id => workflow.jobs[id]['timeout-minutes'];
  assert.deepEqual(['gate', 'dispatch', 'release-summary', 'pages', 'release', 'release-dry-run'].map(minutes), [10, 10, 10, 30, 30, 30]);
  // Publications may be long (e.g. every target of a multiplatform library).
  assert.equal(workflows['publish-npmjs.yml'].jobs.publish['timeout-minutes'], 120);
  const timestamp = { ...config, options: { ...config.options, coverage: false, artifacts: [{ name: 'dist', paths: ['dist'] }] }, release: { provider: 'timestamp', artifact: 'dist' } };
  assert.equal(compile(timestamp).workflow.jobs.release['timeout-minutes'], 30);
  // A project's own release command may also publish.
  assert.equal(compile({ ...config, release: { provider: 'semantic-release' } }).workflow.jobs.release['timeout-minutes'], 120);
});

test('execution.timeouts reaches delivery jobs and publications; timeoutMinutes stays with validation', () => {
  const { workflow, workflows } = compile(JSON.parse(JSON.stringify({ ...delivering, execution: { timeoutMinutes: 5, timeouts: { gate: 3, release: 45, 'publish-*': 200, 'publish-npmjs': 15 } } })));
  assert.equal(workflow.jobs['test-ubuntu']['timeout-minutes'], 5);
  assert.equal(workflow.jobs.gate['timeout-minutes'], 3);
  assert.equal(workflow.jobs.release['timeout-minutes'], 45);
  assert.equal(workflow.jobs.pages['timeout-minutes'], 30);
  assert.equal(workflow.jobs['publish-npmjs']['timeout-minutes'], undefined);
  assert.equal(workflows['publish-npmjs.yml'].jobs.publish['timeout-minutes'], 15);
  assert.equal(workflows['publish-custom.yml'].jobs.publish['timeout-minutes'], 200);
});

test('estimates allow half again the slowest successful run, at least five minutes more, from three runs on', () => {
  const compilation = compile(config);
  const names = Object.fromEntries(Object.entries(compilation.workflow.jobs).map(([id, j]) => [id, j.name]));
  const history = [
    [job(names.build, 4), job(names['test-ubuntu'], 30), job(names['test-windows'], 9)],
    [job(names.build, 6), job(names['test-ubuntu'], 40), job(names['test-windows'], 9)],
    [job(names.build, 5), job(names['test-ubuntu'], 20), job(names['test-windows'], 90, 'failure'), job('Renamed job', 3)],
  ];
  assert.deepEqual(estimateTimeouts(compilation, history), { build: 11, 'test-ubuntu': 60 });
});

test('the timeouts command reads recent runs with gh and prints a configuration snippet', ghStub, t => {
  const root = mkdtempSync(join(tmpdir(), 'gha-timeouts-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(join(root, 'gha.config.json'), JSON.stringify(config));
  const names = Object.fromEntries(Object.entries(compile(config).workflow.jobs).map(([id, j]) => [id, j.name]));
  const jobs = { jobs: [job(names.build, 4), job(names['test-ubuntu'], 12)] };
  const bin = join(root, 'bin');
  mkdirSync(bin);
  writeFileSync(join(bin, 'gh'), `#!/usr/bin/env bash
case "$*" in
  *workflows/ci.yml/runs*) echo '{"workflow_runs":[{"id":1},{"id":2},{"id":3}]}';;
  *runs/*/jobs*) echo '${JSON.stringify(jobs)}';;
  *) exit 1;;
esac`);
  chmodSync(join(bin, 'gh'), 0o755);
  const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
  const r = spawnSync(process.execPath, [cli, 'timeouts', '--root', root], { encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${dirname(process.execPath)}:${process.env.PATH}` } });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /execution:\n {2}timeouts:\n {4}build: 9\n {4}test-ubuntu: 18\n/);
  assert.match(r.stdout, /3 successful runs/);
});
