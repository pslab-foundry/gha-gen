// Jobs holding release credentials restore no cache: validation jobs, which run every dependency's code, write them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compile } from '../dist/api/index.js';

const base = { schemaVersion: 1, components: {
  web: { profile: 'node-npm', path: 'web', options: { os: ['ubuntu-latest'], versions: ['24'] } },
  py: { profile: 'python-uv', path: 'py', options: { os: ['ubuntu-latest'], versions: ['3.12'], coverage: false } },
  jvm: { profile: 'kotlin-jvm', path: 'jvm', options: { os: ['ubuntu-latest'], java: { versions: ['21'] } } },
} };
const sha = 'a'.repeat(40);
const setups = ['actions/setup-node', 'actions/setup-python', 'actions/setup-java', 'astral-sh/setup-uv', 'gradle/actions/setup-gradle'];
const custom = { type: 'command', command: 'true', setup: setups.map(action => ({ uses: `${action}@${sha}` })) };
const uncached = step => ({
  'actions/setup-node': step.with?.cache === undefined && step.with?.['package-manager-cache'] === false,
  'actions/setup-python': step.with?.cache === undefined,
  'actions/setup-java': step.with?.cache === undefined,
  'astral-sh/setup-uv': step.with?.['enable-cache'] === false,
  'gradle/actions/setup-gradle': step.with?.['cache-disabled'] === true,
})[step.uses?.split('@')[0]];
const check = (steps, where) => { for (const step of steps) assert.notEqual(uncached(step), false, `${where}: ${step.uses} may restore a cache`); };

test('publication workflows of every type restore no cache', () => {
  const release = { provider: 'semantic-release', managed: true, dryRun: true, publish: { npmjs: { type: 'npm', component: 'web' }, pypi: { type: 'pypi', component: 'py' }, maven: { type: 'gradle', component: 'jvm', tasks: ['publish'] }, custom } };
  const { workflow, workflows } = compile({ ...base, release });
  for (const [file, w] of Object.entries(workflows)) check(w.jobs.publish.steps, file);
  assert.equal(workflows['publish-custom.yml'].jobs.publish.steps.filter(s => uncached(s) === true).length, setups.length);
  for (const id of ['release', 'release-dry-run']) check(workflow.jobs[id].steps, id);
});

test('release jobs of every toolchain restore no cache; validation jobs still do', () => {
  for (const toolchain of ['node', 'uv', 'gradle']) {
    const { jobs } = compile({ ...base, release: { provider: 'semantic-release', toolchain, setup: custom.setup } }).workflow;
    check(jobs.release.steps, toolchain);
    assert.equal(jobs['test-web-ubuntu'].steps.find(s => s.uses?.startsWith('actions/setup-node@')).with.cache, 'npm');
  }
});

test('a cache the configuration asks for explicitly is kept', () => {
  const setup = [{ uses: `actions/setup-node@${sha}`, with: { cache: 'npm' } }, { uses: `gradle/actions/setup-gradle@${sha}`, with: { 'cache-disabled': false } }];
  const steps = compile({ ...base, release: { provider: 'semantic-release', managed: true, publish: { custom: { ...custom, setup } } } }).workflows['publish-custom.yml'].jobs.publish.steps;
  assert.equal(steps.find(s => s.uses?.startsWith('actions/setup-node@')).with.cache, 'npm');
  assert.equal(steps.find(s => s.uses?.startsWith('gradle/actions/setup-gradle@')).with['cache-disabled'], false);
});
