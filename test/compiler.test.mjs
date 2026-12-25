import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compile, emitYaml } from '../dist/api/index.js';
const base = {schemaVersion: 1};
const jobsFor = (r, f) => r.plan.jobs.filter(j => j.tasks.some(t => t.family === f));
const stepsFor = (r, f) => jobsFor(r, f).flatMap(j => r.workflow.jobs[j.id].steps);
test('Python tests 12 combinations in 3 jobs besides static checks with per-version environments and locked uv', () => {
  const r = compile({...base, profile: 'python-uv', options: {versions: ['3.10', '3.11', '3.12', '3.13'], coverage: false}});
  assert.equal(jobsFor(r, 'python').length, 4);
  assert.equal(r.tasks.filter(t => t.stage === 'test').length, 12);
  const s = stepsFor(r, 'python');
  assert.ok(s.some(x => x.run?.includes('uv sync --locked --python 3.10')));
  assert.ok(s.some(x => x.env?.UV_PROJECT_ENVIRONMENT === '.venv-ci-3.13'));
  assert.equal(s.filter(x => x.uses?.includes('setup-uv')).length, 4);
  assert.equal(r.workflow.jobs['gate'].needs.length, 4);
  assert.ok(r.workflow.jobs['gate'].if.includes('always()'));
  const p = compile({...base, profile: 'python-uv', execution: {strategy: 'parallel'}, options: {versions: ['3.10', '3.11', '3.12', '3.13'], coverage: false}});
  assert.equal(p.tasks.length, r.tasks.length); assert.equal(jobsFor(p, 'python').length, 13);
});
test('Gradle backend groups explicit vendor-aware toolchain tasks into one action per runner', () => {
  const r = compile({...base, profile: 'kotlin-jvm', options: {os: ['ubuntu-latest'], java: {versions: ['17', '21'], vendors: ['temurin', 'oracle'], strategy: 'toolchains', taskMap: {'temurin:17': ['testTemurin17'], 'temurin:21': ['testTemurin21'], 'oracle:17': ['testOracle17'], 'oracle:21': ['testOracle21']}}}});
  const jobs = jobsFor(r, 'jvm'); assert.equal(jobs.length, 1);
  assert.equal(jobs[0].tasks.length, 4);
  const actions = stepsFor(r, 'jvm').filter(s => s.uses?.includes('build-check-deploy-gradle-action'));
  assert.equal(actions.length, 1);
  for (const name of ['testTemurin17', 'testTemurin21', 'testOracle17', 'testOracle21']) assert.ok(actions[0].with['check-command'].includes(name));
  assert.equal(actions[0].with['should-deploy'], false);
  assert.throws(() => compile({...base, profile: 'kotlin-jvm', options: {java: {versions: ['17'], vendors: ['temurin', 'oracle'], strategy: 'toolchains'}}}), /task map/i);
});
test('Gradle matrix does not merge incompatible Gradle JVMs', () => {
  const r = compile({...base, profile: 'kotlin-jvm', options: {os: ['ubuntu-latest'], java: {versions: ['17', '21'], vendors: ['temurin']}}});
  assert.equal(jobsFor(r, 'jvm').length, 2);
});
test('mixed components preserve working directories and generate stable workflows', () => {
  const config = {...base, components: {backend: {profile: 'python-uv', path: 'backend', options: {os: ['ubuntu-latest'], versions: ['3.11'], coverage: false}}, frontend: {profile: 'typescript-npm', path: 'frontend', options: {os: ['ubuntu-latest'], versions: ['22', '24']}}, paper: {profile: 'latex-paper', path: 'paper', options: {backend: 'make', command: 'make ci', artifacts: [{name: 'paper-pdfs', paths: ['build/*.pdf']}]}}}};
  const r = compile(config);
  assert.ok(r.tasks.some(t => t.id.startsWith('backend.')));
  assert.ok(r.tasks.some(t => t.id.startsWith('frontend.')));
  assert.ok(r.tasks.some(t => t.id.startsWith('paper.')));
  assert.ok(Object.values(r.workflow.jobs).flatMap(j => j.steps).some(s => s['working-directory'] === 'paper'));
  assert.equal(emitYaml(r.workflow), emitYaml(compile(config).workflow));
});
test('LaTeX build supports variants, and custom profiles can add logical tasks', () => {
  const r = compile({...base, profile: 'latex-paper', options: {backend: 'latexmk', documents: [{root: 'main.tex', id: 'anonymous', env: {ANONYMOUS: 'true'}}, {root: 'main.tex', id: 'final', env: {ANONYMOUS: 'false'}}]}});
  assert.equal(r.tasks.length, 2);
  assert.equal(jobsFor(r, 'latex').length, 1);
  const steps = stepsFor(r, 'latex'); assert.ok(steps.some(s => s.run?.includes('-outdir=build/anonymous'))); assert.ok(steps.some(s => s.env?.ANONYMOUS === 'false'));
});
test('rejects invalid config and unsupported options instead of silently ignoring them', () => {
  for (const bad of [{schemaVersion: 2, profile: 'python-uv'}, {...base, profile: 'unknown'}, {...base, profile: 'python-uv', options: {typo: true}}, {...base, components: {'bad id': {profile: 'python-uv'}}}, {...base, components: {app: {profile: 'python-uv', path: '../other'}}}, {...base, profile: 'python-uv', options: {versions: []}}]) assert.throws(() => compile(bad));
});
test('npm profile accepts shared setup steps before installing dependencies', () => {
  const r = compile({...base, profile: 'typescript-npm', options: {os: ['ubuntu-latest'], versions: ['22', '24'], setup: [{uses: 'astral-sh/setup-uv@1db35dd8eee11c5894872e0b383ae6c406cf738d'}]}});
  const steps = stepsFor(r, 'node'); assert.equal(jobsFor(r, 'node').length, 1);
  assert.equal(steps.filter(s => s.uses?.startsWith('astral-sh/setup-uv@')).length, 1);
  assert.ok(steps.findIndex(s => s.uses?.startsWith('astral-sh/setup-uv@')) < steps.findIndex(s => s.run === 'npm ci'));
});
test('Python defaults cover the supported CPython releases 3.11 to 3.14', () => {
  const r = compile({...base, profile: 'python-uv', options: {os: ['ubuntu-latest'], coverage: false}});
  assert.deepEqual(r.tasks.filter(t => t.stage === 'test').map(t => t.variant.version), ['3.11', '3.12', '3.13', '3.14']);
});
test('Gradle profiles accept shared setup steps, run in every Gradle job before its suites', () => {
  const provision = {name: 'Provision the native libraries', run: './.github/scripts/provision.sh', shell: 'bash'};
  const r = compile({...base, profile: 'kotlin-mpp', options: {os: ['ubuntu-latest', 'macos-latest'], java: {versions: ['21']}, native: {'ubuntu-latest': ['linuxX64Test']}, setup: [provision]}});
  const gradleJobs = r.plan.jobs.filter(j => j.tasks.some(t => ['gradle', 'jvm', 'kotlin-native'].includes(t.family)));
  assert.ok(gradleJobs.length >= 3);
  for (const j of gradleJobs) {
    const steps = r.workflow.jobs[j.id].steps;
    const at = steps.findIndex(s => s.run === provision.run);
    assert.ok(at > 0, `${j.id} provisions`);
    assert.ok(at < steps.findIndex(s => s.uses?.startsWith('DanySK/')), `${j.id} provisions before the Gradle composite`);
  }
  assert.throws(() => compile({...base, profile: 'kotlin-mpp', options: {setup: [{run: 'x', uses: 'y@z'}]}}));
});
test('Gradle JS suites expand Node version sets and format the Node property value', () => {
  const r = compile({...base, profile: 'kotlin-mpp', options: {os: ['ubuntu-latest'], java: {versions: ['21']}, js: {versions: ['lts>=22'], nodePropertyValue: '{version}-latest'}}});
  const js = r.tasks.filter(t => t.family === 'kotlin-js');
  assert.deepEqual(js.map(t => t.variant.version), ['22', '24', '26']);
  assert.ok(js.every(t => t.operations.some(op => op.command?.endsWith(` -PnodeVersion=${t.variant.version}-latest`))), JSON.stringify(js.map(t => t.operations)));
  const plain = compile({...base, profile: 'kotlin-mpp', options: {os: ['ubuntu-latest'], java: {versions: ['21']}, js: {versions: ['24']}}}).tasks.find(t => t.family === 'kotlin-js');
  assert.ok(plain.operations.some(op => op.command?.endsWith(' -PnodeVersion=24')));
  for (const bad of ['22-latest', '{major}', 'x; rm -rf /{version}'])
    assert.throws(() => compile({...base, profile: 'kotlin-mpp', options: {js: {nodePropertyValue: bad}}}), undefined, bad);
});
