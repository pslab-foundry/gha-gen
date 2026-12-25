// Generated jobs do each thing once, and only where it is needed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse } from 'yaml';
import { compile, generateFiles } from '../dist/api/index.js';
import { simulate, simulateGenerated } from './support/simulator.mjs';

const single = (profile, options, extra = {}) => ({ schemaVersion: 1, profile, branches: { stable: ['main'] }, options: { os: ['ubuntu-latest'], ...options }, ...extra });
const ci = config => parse(generateFiles(config)['.github/workflows/ci.yml']);

test('a job restores the npm cache once, whatever number of Node versions it sets up', () => {
  for (const strategy of ['by-runtime', 'parallel', 'matrix'])
    for (const [id, job] of Object.entries(ci(single('node-npm', { versions: ['22', '24', '26'] }, { execution: { strategy } })).jobs)) {
      const setups = job.steps.filter(s => s.uses?.startsWith('actions/setup-node@'));
      if (!setups.length) continue;
      assert.equal(setups[0].with.cache, 'npm', id);
      for (const s of setups.slice(1)) {
        assert.equal(s.with.cache, undefined);
        assert.equal(s.with['package-manager-cache'], false, 'nor by default, for projects with a packageManager');
      }
    }
});

test('without publications, the release job sums itself up', () => {
  const release = publish => ({ release: { provider: 'semantic-release', managed: true, ...(publish ? { publish } : {}) } });
  const config = single('node-npm', { versions: ['24'] }, release());
  assert.equal(ci(config).jobs['release-summary'], undefined);
  assert.ok(ci(single('node-npm', { versions: ['24'] }, release({ npmjs: { type: 'npm', component: 'project' } }))).jobs['release-summary']);
  const run = npx => simulateGenerated(generateFiles(config), { event: 'push', ref: 'refs/heads/main', commands: { npm: 'exit 0', npx } });
  assert.match(run('echo "tag=1.2.0" >> "$GITHUB_OUTPUT"').jobs.release.summary, /^## Release 1\.2\.0 ✅$/m);
  assert.match(run('exit 0').jobs.release.summary, /^## Release ⏭ no new version$/m);
});

test('publications know the tag as well as the version', () => {
  const files = generateFiles({ schemaVersion: 1, profile: 'generic', options: { commands: ['true'] }, release: { provider: 'semantic-release', managed: true, publish: { custom: { type: 'command', command: 'deliver "$TAG" "$VERSION"' } } } });
  const run = tag => simulate(files['.github/workflows/publish-custom.yml'], { event: 'workflow_dispatch', inputs: { tag }, commands: { deliver: 'exit 0' } }).calls.find(c => c.startsWith('deliver'));
  assert.equal(run('1.2.0'), 'deliver 1.2.0 1.2.0');
  assert.equal(run('v1.0.0'), 'deliver v1.0.0 1.0.0', 'tags older than the managed release may have a v');
});

test('change detection is the first job, under one name', () => {
  const { jobs } = ci(single('node-npm', { versions: ['24'] }, { changes: { ignore: ['README.md'] } }));
  assert.equal(Object.keys(jobs)[0], 'changes');
  assert.equal(jobs.changes.name, 'Changes');
  assert.deepEqual(jobs.changes.steps.map(s => s.name).filter(n => !/^Check out/.test(n)), ['Detect changes']);
});

test('every uploaded artifact has a retention', () => {
  const { jobs } = ci(single('python-uv', { versions: ['3.12'] }, { documentation: { command: 'true', path: 'site' } }));
  for (const s of Object.values(jobs).flatMap(j => j.steps))
    if (s.uses?.startsWith('actions/upload-artifact@')) assert.ok(s.with['retention-days'], s.name);
});

test('only the steps that run pytest ask it for a report, each task reading its own', () => {
  const { jobs } = ci(single('python-uv', { versions: ['3.12', '3.13'] }));
  const named = suffix => jobs['test-ubuntu'].steps.filter(s => s.name.endsWith(`› ${suffix}`));
  assert.ok(named('Coverage')[0].env.PYTEST_ADDOPTS);
  assert.equal(named('Coverage report')[0].env.PYTEST_ADDOPTS, undefined);
  assert.equal(named('Coverage HTML')[0].env.PYTEST_ADDOPTS, undefined);
  assert.deepEqual(named('Report').map(s => [s.env.JUNIT, s.env.PREVIOUS]), [['./.gha-gen-junit/3.12.xml', undefined], ['./.gha-gen-junit/3.13.xml', undefined]]);
});

test('Gradle suites, which share their results folder, still tell their files apart; a missing record loses none', () => {
  const suites = single('kotlin-jvm', { java: { versions: ['17', '21'], strategy: 'toolchains', taskMap: { 'temurin:17': ['a'], 'temurin:21': ['b'] } } });
  const { scripts, workflow } = compile(suites);
  assert.match(JSON.stringify(workflow.jobs['test-ubuntu']), /PREVIOUS='test\.ubuntu\.java17'/);
  assert.match(scripts['.github/scripts/gha-gen/report-task.sh'], /\[ ! -f "\$reports\/\$PREVIOUS\.json" \]/);
});

test('inputs at their default are left out', () => {
  const steps = cache => Object.values(ci(single('kotlin-jvm', { backend: 'direct', java: { versions: ['21'] }, ...(cache === undefined ? {} : { cache }) })).jobs).flatMap(j => j.steps).filter(s => s.uses?.startsWith('gradle/actions/setup-gradle@'));
  for (const s of steps()) assert.equal(s.with['cache-disabled'], undefined);
  for (const s of steps(false)) assert.equal(s.with['cache-disabled'], true);
});
