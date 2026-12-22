// The Node profile: build scripts run once before the tests; one test cell measures coverage and summarizes it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { compile } from '../dist/api/index.js';

const config = {
  schemaVersion: 1, profile: 'typescript-npm', execution: { strategy: 'compact' },
  options: { os: ['ubuntu-latest', 'windows-latest', 'macos-latest'], versions: ['22', '24'], build: ['lint', 'bugfind', 'build'], scripts: ['test', 'check'], coverage: 'test:coverage' },
};
/** A job's text, with the scripts it runs from .github/scripts. */
const text = (r, job) => { const own = JSON.stringify(job); return [own, ...Object.entries(r.scripts).filter(([p]) => own.includes(p)).map(([, s]) => s)].join('\n'); };

test('Node build scripts run once, in a build job that the test jobs wait for', () => {
  const r = compile(config);
  const jobs = Object.entries(r.workflow.jobs);
  const builds = jobs.filter(([, j]) => /npm run lint/.test(text(r, j)));
  assert.equal(builds.length, 1);
  const [buildId, build] = builds[0];
  assert.match(text(r, build), /npm ci[\s\S]*npm run lint[\s\S]*npm run bugfind[\s\S]*npm run build/);
  assert.match(build['runs-on'], /ubuntu/);
  const tests = jobs.filter(([, j]) => /npm run check/.test(text(r, j)));
  assert.equal(tests.length, 3, 'compact: one test job per OS');
  for (const [, j] of tests) assert.ok(j.needs.includes(buildId), JSON.stringify(j.needs));
  assert.equal(compile({ ...config, options: { ...config.options, build: undefined } }).plan.jobs.some(j => j.tasks.some(t => t.stage === 'build')), false, 'no build job without build scripts');
});

test('Node coverage runs on one cell in place of the test script, and its totals go to the job summary', t => {
  const r = compile(config);
  const jobs = Object.values(r.workflow.jobs);
  const covered = jobs.filter(j => /npm run test:coverage/.test(text(r, j)));
  assert.equal(covered.length, 1);
  assert.match(covered[0]['runs-on'], /ubuntu/);
  const steps = covered[0].steps;
  assert.ok(steps.some(s => s.uses?.startsWith('actions/upload-artifact@') && /coverage/.test(s.with.path)), 'the report is uploaded');
  const summary = steps.find(s => / › Coverage summary$|^Coverage summary$/.test(s.name));
  assert.ok(summary, steps.map(s => s.name).join(', '));
  const cwd = mkdtempSync(join(tmpdir(), 'gha-gen-node-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  for (const [p, s] of Object.entries(r.scripts)) { mkdirSync(dirname(join(cwd, p)), { recursive: true }); writeFileSync(join(cwd, p), s); }
  mkdirSync(join(cwd, 'coverage'));
  const total = k => ({ total: 200, covered: 150, skipped: 0, pct: { lines: 97.83, statements: 97.83, functions: 97.64, branches: 89.62 }[k] });
  writeFileSync(join(cwd, 'coverage/coverage-summary.json'), JSON.stringify({ total: Object.fromEntries(['lines', 'statements', 'functions', 'branches'].map(k => [k, total(k)])) }));
  const ran = spawnSync('bash', ['-e', '-c', summary.run], { cwd, env: { ...process.env, ...summary.env, GITHUB_STEP_SUMMARY: join(cwd, 'summary'), GITHUB_WORKSPACE: cwd }, encoding: 'utf8' });
  assert.equal(ran.status, 0, ran.stderr);
  const written = readFileSync(join(cwd, 'summary'), 'utf8');
  assert.match(written, /^## Coverage/m);
  assert.match(written, /\| Lines \| 97\.83 ?% \| 150 \/ 200 \|/);
  assert.match(written, /\| Branches \| 89\.62 ?% \|/);
  const others = jobs.filter(j => j !== covered[0] && /npm run check/.test(text(r, j)));
  for (const j of others) assert.match(text(r, j), /npm run test\b(?!:)/, 'other cells run the plain tests');
});

test('a missing coverage report warns instead of failing the job', t => {
  const r = compile(config);
  const summary = Object.values(r.workflow.jobs).flatMap(j => j.steps).find(s => / › Coverage summary$|^Coverage summary$/.test(s.name));
  const cwd = mkdtempSync(join(tmpdir(), 'gha-gen-node-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  for (const [p, s] of Object.entries(r.scripts)) { mkdirSync(dirname(join(cwd, p)), { recursive: true }); writeFileSync(join(cwd, p), s); }
  const ran = spawnSync('bash', ['-e', '-c', summary.run], { cwd, env: { ...process.env, ...summary.env, GITHUB_STEP_SUMMARY: join(cwd, 'summary') }, encoding: 'utf8' });
  assert.equal(ran.status, 0, ran.stderr);
  assert.match(ran.stdout, /^::warning::No coverage summary at coverage\/coverage-summary\.json/m);
});
