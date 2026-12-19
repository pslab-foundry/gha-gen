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

test('execution.timeouts sets per-job budgets by job id pattern over timeoutMinutes', () => {
  const jobs = compile({ ...config, execution: { ...config.execution, timeoutMinutes: 20, timeouts: { 'project_test_windows-*': 40 } } }).workflow.jobs;
  assert.equal(jobs['project_test_windows-latest_3_12']['timeout-minutes'], 40);
  assert.equal(jobs['project_test_ubuntu-latest_3_12']['timeout-minutes'], 20);
  const only = compile({ ...config, execution: { ...config.execution, timeouts: { project_check: 7 } } }).workflow.jobs;
  assert.equal(only.project_check['timeout-minutes'], 7);
  assert.equal(only['project_test_ubuntu-latest_3_12']['timeout-minutes'], undefined);
  for (const timeouts of [{ 'nothing*': 5 }, { project_check: 0 }, { project_check: '5' }])
    assert.throws(() => compile({ ...config, execution: { ...config.execution, timeouts } }), /timeouts/);
});

test('estimates allow half again the slowest successful run, at least five minutes more, from three runs on', () => {
  const compilation = compile(config);
  const names = Object.fromEntries(Object.entries(compilation.workflow.jobs).map(([id, j]) => [id, j.name]));
  const history = [
    [job(names.project_check, 4), job(names['project_test_ubuntu-latest_3_12'], 30), job(names['project_test_windows-latest_3_12'], 9)],
    [job(names.project_check, 6), job(names['project_test_ubuntu-latest_3_12'], 40), job(names['project_test_windows-latest_3_12'], 9)],
    [job(names.project_check, 5), job(names['project_test_ubuntu-latest_3_12'], 20), job(names['project_test_windows-latest_3_12'], 90, 'failure'), job('Renamed job', 3)],
  ];
  assert.deepEqual(estimateTimeouts(compilation, history), { project_check: 11, 'project_test_ubuntu-latest_3_12': 60 });
});

test('the timeouts command reads recent runs with gh and prints a configuration snippet', t => {
  const root = mkdtempSync(join(tmpdir(), 'gha-timeouts-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(join(root, 'gha.config.json'), JSON.stringify(config));
  const names = Object.fromEntries(Object.entries(compile(config).workflow.jobs).map(([id, j]) => [id, j.name]));
  const jobs = { jobs: [job(names.project_check, 4), job(names['project_test_ubuntu-latest_3_12'], 12)] };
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
  assert.match(r.stdout, /execution:\n  timeouts:\n    project_check: 9\n    project_test_ubuntu-latest_3_12: 18\n/);
  assert.match(r.stdout, /3 successful runs/);
});
