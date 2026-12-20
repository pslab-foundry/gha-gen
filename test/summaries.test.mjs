// One summary per phase: the gate's grid for validation, the release summary for delivery. Jobs and actions add none.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compile, generateFiles } from '../dist/api/index.js';
import { simulateGenerated } from './support/simulator.mjs';
import { parse as require_yaml } from 'yaml';

const setupGradle = 'gradle/actions/setup-gradle@8da46b539cd8fe6ab27ca75128919a18d757604c';
const steps = workflow => Object.values(workflow.jobs).flatMap(j => j.steps ?? []);

test('only the gate writes a summary of the validation run', () => {
  const config = { schemaVersion: 1, branches: { stable: ['main'] }, components: { lint: { profile: 'generic', options: { stage: 'build', commands: ['lint'] } }, e2e: { profile: 'generic', options: { commands: ['e2e'] } } }, release: { provider: 'semantic-release' } };
  const run = simulateGenerated(generateFiles(config), { event: 'push', ref: 'refs/heads/main', commands: { lint: 'true', e2e: 'true', npm: 'true', npx: 'true' } });
  assert.equal(run.jobs.gate.result, 'success');
  assert.deepEqual(Object.entries(run.jobs).filter(([, j]) => j.summary.trim()).map(([id]) => id), ['gate']);
});

test('Gradle setup steps add no job summary of their own unless a step asks for one', () => {
  const direct = compile({ schemaVersion: 1, profile: 'kotlin-jvm', options: { backend: 'direct', os: ['ubuntu-latest'], java: { versions: ['21'] } } }).workflow;
  const own = steps(direct).filter(s => s.uses?.startsWith('gradle/actions/setup-gradle@'));
  assert.ok(own.length);
  for (const s of own) assert.equal(s.with['add-job-summary'], 'never');
  const user = compile({ schemaVersion: 1, components: {
    a: { profile: 'generic', options: { commands: ['./gradlew check'], setup: [{ uses: setupGradle }] } },
    b: { profile: 'generic', options: { commands: ['./gradlew test'], setup: [{ uses: setupGradle, with: { 'add-job-summary': 'on-failure' } }] } },
  }, documentation: { command: './gradlew site', path: 'site', setup: [{ uses: setupGradle }] } }).workflow;
  assert.equal(user.jobs['test-a'].steps.find(s => s.uses === setupGradle).with['add-job-summary'], 'never');
  assert.equal(user.jobs['test-b'].steps.find(s => s.uses === setupGradle).with['add-job-summary'], 'on-failure');
  assert.equal(user.jobs.docs.steps.find(s => s.uses === setupGradle).with['add-job-summary'], 'never');
  const files = generateFiles({ schemaVersion: 1, components: { jvm: { profile: 'kotlin-jvm', options: { os: ['ubuntu-latest'], java: { versions: ['21'] } } } }, release: { provider: 'semantic-release', managed: true, publish: {
    maven: { type: 'gradle', component: 'jvm', tasks: ['publish'] },
    other: { type: 'command', command: './gradlew x', setup: [{ uses: setupGradle }] },
  } } });
  for (const id of ['maven', 'other'])
    for (const s of Object.values(require_yaml(files[`.github/workflows/publish-${id}.yml`]).jobs).flatMap(j => j.steps).filter(s => s.uses?.startsWith('gradle/actions/setup-gradle@')))
      assert.equal(s.with['add-job-summary'], 'never', id);
});

test('LaTeX page counts are annotations, not summary lines', () => {
  const { workflow } = compile({ schemaVersion: 1, profile: 'latex-paper', options: { documents: [{ id: 'main', root: 'main.tex', maxPages: 10 }] } });
  const check = steps(workflow).find(s => /page limit/.test(s.name ?? ''));
  assert.ok(check);
  assert.doesNotMatch(check.run, /GITHUB_STEP_SUMMARY/);
  assert.match(check.run, /::notice::/);
});
