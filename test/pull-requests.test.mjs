// Branch pushes validate every branch; pull requests are validated by their own run only when they come from
// another repository (a fork). A team pull request's run defers to the branch push: its gate is named
// `Gate · on push`, so it can never satisfy a required `Gate` check.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse } from 'yaml';
import { compile, generateFiles } from '../dist/api/index.js';
import { interpolate, simulateGenerated } from './support/simulator.mjs';

const config = (extra = {}) => ({ schemaVersion: 1, profile: 'python-uv', options: { os: ['ubuntu-latest'], versions: ['3.12'], coverage: false }, branches: { stable: ['main'] }, release: { provider: 'semantic-release' }, ...extra });
const run = (cfg, options) => simulateGenerated(generateFiles(cfg), { commands: { uv: 'exit 0', npm: 'exit 0', npx: 'exit 0', gh: 'exit 0' }, ...options });
const team = { event: 'pull_request', ref: 'refs/pull/7/merge', payload: { pull_request: { head: { repo: { full_name: 'owner/repo' } } } } };
const fork = { event: 'pull_request', ref: 'refs/pull/8/merge', payload: { pull_request: { head: { repo: { full_name: 'someone/repo' } } } } };
const validation = r => Object.entries(r.jobs).filter(([id]) => !['gate', 'release'].includes(id));

test('pushes to every branch are validated; only stable branches release', () => {
  assert.deepEqual(compile(config()).workflow.on.push, { branches: ['**'] });
  const feature = run(config(), { event: 'push', ref: 'refs/heads/feature/a' });
  assert.equal(feature.triggered, true);
  for (const [id, job] of validation(feature)) assert.equal(job.result, 'success', id);
  assert.equal(feature.jobs.gate.result, 'success');
  assert.equal(feature.jobs.release.result, 'skipped');
  assert.equal(run(config(), { event: 'push', ref: 'refs/heads/main' }).jobs.release.result, 'success');
  assert.equal(run(config(), { event: 'push', ref: 'refs/tags/1.0.0' }).triggered, false, 'tags are not branches');
});

test('a pull request from the team defers to its branch push: validation is skipped and the gate is renamed', () => {
  const r = run(config(), team);
  for (const [id, job] of validation(r)) assert.equal(job.result, 'skipped', id);
  assert.equal(r.jobs.gate.result, 'success');
  assert.equal(r.jobs.gate.name, 'Gate · on push');
  assert.match(r.jobs.gate.summary, /^## CI ⏭ validated on push$/m);
});

test('a pull request from a fork is validated by its own run, behind the required Gate', () => {
  const r = run(config(), fork);
  for (const [id, job] of validation(r)) assert.equal(job.result, 'success', id);
  assert.equal(r.jobs.gate.result, 'success');
  assert.equal(r.jobs.gate.name, 'Gate');
  assert.equal(r.jobs.release.result, 'skipped');
  assert.equal(run(config(), { event: 'push', ref: 'refs/heads/main' }).jobs.gate.name, 'Gate');
});

test('with change detection, a team pull request skips the selection too', () => {
  const r = run(config({ changes: { ignore: ['README.md'] } }), team);
  assert.equal(r.jobs.dispatch.result, 'skipped');
  for (const [id, job] of validation(r)) assert.equal(job.result, 'skipped', id);
  assert.equal(r.jobs.gate.result, 'success');
  assert.equal(r.jobs.gate.name, 'Gate · on push');
  assert.equal(parse(generateFiles(config({ changes: { ignore: ['README.md'] } }))['.github/workflows/ci.yml']).jobs.dispatch.name, 'Select');
});

test('pullRequests: all validates every pull request and, by default, pushes only to stable and release branches', () => {
  const all = config({ pullRequests: 'all' });
  assert.deepEqual(compile(all).workflow.on.push, { branches: ['main'] });
  const r = run(all, team);
  for (const [id, job] of validation(r)) assert.equal(job.result, 'success', id);
  assert.equal(r.jobs.gate.name, 'Gate');
  assert.throws(() => compile(config({ pullRequests: 'forks' })), /pullRequests/);
});

test('a newer push cancels the outdated run of a pull request or non-stable branch, never of a stable branch', () => {
  const cancel = compile(config()).workflow.concurrency['cancel-in-progress'];
  const evaluate = (event_name, ref_name) => interpolate(cancel, { github: { event_name, ref_name } });
  assert.equal(evaluate('pull_request', '7/merge'), 'true');
  assert.equal(evaluate('push', 'feature/a'), 'true');
  assert.equal(evaluate('push', 'main'), 'false');
  assert.equal(evaluate('workflow_dispatch', 'feature/a'), 'false');
});

test('external-only pull request validation requires every branch push to be validated', () => {
  // Otherwise a team pull request from an unlisted branch would be validated by neither run.
  assert.throws(() => compile(config({ branches: { stable: ['main'], push: ['main', 'release/**'] } })), /branches\.push.*\*\*.*pullRequests/);
  assert.deepEqual(compile(config({ pullRequests: 'all', branches: { stable: ['main'], push: ['main', 'release/**'] } })).workflow.on.push, { branches: ['main', 'release/**'] });
});
