import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, chmodSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {compile, builtinModules, emitYaml} from '../dist/api/index.js';
test('qualified Gradle tasks are accepted, grouped execution continues on failure', t => {
  const config = {schemaVersion: 1, profile: 'kotlin-jvm', options: {os: ['ubuntu-latest'], retryAttempts: 1, java: {versions: ['17', '21'], strategy: 'toolchains', taskMap: {'temurin:17': [':core:fail'], 'temurin:21': [':core:pass']}}, tasks: {build: [], check: [], lint: []}}};
  const result = compile(config); const job = Object.values(result.workflow.jobs).find(j => j.steps.some(s => s.uses?.includes('build-check-deploy-gradle-action'))); const script = job.steps.find(s => s.uses?.includes('build-check-deploy-gradle-action')).with['check-command'];
  const cwd = mkdtempSync(join(tmpdir(), 'gha-gradle-')); t.after(() => rmSync(cwd, {recursive: true, force: true}));
  writeFileSync(join(cwd, 'gradlew'), '#!/usr/bin/env bash\necho "$1" >> calls\n[[ "$1" != ":core:fail" ]]\n'); chmodSync(join(cwd, 'gradlew'), 0o755);
  for (const [p, text] of Object.entries(result.scripts)) { mkdirSync(join(cwd, p, '..'), {recursive: true}); writeFileSync(join(cwd, p), text); }
  const summary = join(cwd, 'summary'); const ran = spawnSync('bash', ['-e', '-c', script], {cwd, env: {...process.env, GITHUB_STEP_SUMMARY: summary, GITHUB_WORKSPACE: cwd, RUNNER_TEMP: cwd}, encoding: 'utf8'});
  assert.equal(ran.status, 1); assert.match(readFileSync(join(cwd, 'calls'), 'utf8'), /:core:fail\n:core:pass/); assert.match(ran.stdout, /: failure[\s\S]*: success/);
});
test('custom adapters can add graph tasks; required suite report fails if a step is skipped', () => {
  const ext = {profiles: ['custom'], contribute(c) { return [{id: c.id + '_custom', name: 'custom', runner: 'ubuntu-latest', family: 'custom', backend: 'shell', setupKey: 'custom', trust: 'validation', permissions: {contents: 'read'}, needs: [], operations: [{kind: 'steps', steps: [{run: 'true', if: 'false', 'continue-on-error': true}]}]}]; }};
  const r = compile({schemaVersion: 1, profile: 'custom'}, [...builtinModules, ext]);
  const report = r.workflow.jobs.project_custom.steps.find(s => s.name === 'Report'); assert.match(report.run, /report-task\.sh/); assert.match(r.scripts['.github/scripts/gha-gen/report-task.sh'], /exit 1/);
  assert.throws(() => compile({schemaVersion: 1, profile: 'custom'}, [{...ext, contribute(c) { return ext.contribute(c).map(t => ({...t, permissions: {contents: 'write'}})); }}]), /read-only/);
});
test('multiline commands use literal YAML blocks rather than escaped giant strings', () => {
  const yaml = emitYaml({run: 'echo hi\n  echo there'}); assert.match(yaml, /^run: \|\S*\n {2}echo hi\n {4}echo there$/m);
});
test('legacy JVM runtime checks can specify Gradle runtime and project properties independently', () => {
  const r = compile({schemaVersion: 1, profile: 'kotlin-mpp', options: {os: ['ubuntu-latest'], java: {versions: ['21'], extra: [{version: '8', vendor: 'zulu', runtime: '17', tasks: ['jvmTest'], properties: {testJvmVersion: '8'}}]}}});
  const task = r.tasks.find(t => t.id.endsWith('java8-zulu')); assert.ok(task); assert.equal(task.backendOptions['java-version'], '17'); assert.match(task.operations[0].command, /-PtestJvmVersion=8/);
});
test('LaTeX discovery stages compiled PDFs instead of uploading unrelated source figures', () => {
  const r = compile({schemaVersion: 1, profile: 'latex-paper', options: {backend: 'danysk'}});
  const steps = Object.values(r.workflow.jobs).flatMap(j => j.steps); assert.ok(steps.some(s => s.run?.includes('LATEX_SUCCESSES'))); assert.ok(steps.some(s => s.with?.path === 'build/gha-gen-pdfs/**/*.pdf'));
});
test('validation steps cannot explicitly request secrets or upload absolute paths', () => {
  const base = {schemaVersion: 1, profile: 'generic', options: {commands: ['true']}};
  assert.throws(() => compile({...base, options: {...base.options, setup: [{uses: 'owner/action@v1', with: {token: '${{ secrets.PRIVATE }}'}}]}}), /secret/i);
  assert.throws(() => compile({...base, options: {...base.options, artifacts: [{name: 'bad', paths: ['C:\\Users\\secrets.txt']}]}}), /artifact path/i);
});
