import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compile } from '../dist/api/index.js';
const config = {schemaVersion: 1, profile: 'generic', options: {commands: ['make ci'], artifacts: [{name: 'pdfs', paths: ['dist/*.pdf']}]}, branches: {stable: ['master']}};
test('timestamp release consumes artifacts in an isolated branch-gated job', () => {
  const {workflow: w} = compile({...config, release: {provider: 'timestamp', artifact: 'pdfs'}});
  const job = w.jobs.release; assert.deepEqual(job.needs, ['gate']); assert.equal(job.permissions.contents, 'write');
  assert.match(job.if, /github.event_name == 'push'/); assert.match(job.if, /refs\/heads\/master/); assert.doesNotMatch(job.if, /workflow_dispatch/);
  assert.ok(job.steps.some(s => s.uses?.includes('download-artifact') && s.with.name === 'pdfs'));
  assert.ok(job.steps.some(s => s.run?.includes('gh release create') && s.run.includes('--target "$GITHUB_SHA"') && !s.run.includes('--clobber')));
  assert.equal(job.steps.some(s => s.uses?.includes('checkout')), false);
  assert.throws(() => compile({...config, release: {provider: 'timestamp', artifact: 'missing'}}), /artifact/i);
});
test('semantic-release preserves external config, uses locked npm, maps explicit secrets', () => {
  const {workflow: w} = compile({...config, release: {provider: 'semantic-release', toolchain: 'uv', manual: true, secrets: {PYPI_TOKEN: 'PYPI_TOKEN'}, permissions: {'id-token': 'write'}}});
  const r = w.jobs.release; assert.match(r.if, /workflow_dispatch/); assert.ok(r.steps.some(s => s.uses?.includes('setup-uv')));
  const s = r.steps.find(s => s.run?.includes('semantic-release')); assert.match(s.run, /npm ci/); assert.equal(s.env.PYPI_TOKEN, '${{ secrets.PYPI_TOKEN }}');
  assert.ok(!JSON.stringify(w.jobs.test).includes('secrets.'));
  assert.throws(() => compile({...config, release: {provider: 'semantic-release', secrets: {TOKEN: "bad' name"}}}), /secret/i);
});
test("the project's package.json decides the Node version of its own semantic-release, unless nodeVersion does", () => {
  const nodeInputs = release => compile({...config, release: {provider: 'semantic-release', ...release}}).workflow.jobs.release.steps.find(s => s.uses?.includes('setup-node')).with;
  for (const toolchain of ['node', 'uv', 'gradle']) {
    const inputs = nodeInputs({toolchain});
    assert.equal(inputs['node-version-file'], 'package.json'); assert.equal(inputs['node-version'], undefined);
  }
  const inputs = nodeInputs({nodeVersion: '24'});
  assert.equal(inputs['node-version'], '24'); assert.equal(inputs['node-version-file'], undefined);
});
test('docs build is a required read-only check, Pages deployment is separately privileged', () => {
  const {workflow: w} = compile({...config, documentation: {command: 'make docs', path: 'site', pages: true}});
  assert.equal(w.jobs['docs'].permissions.contents, 'read'); assert.ok(w.jobs['gate'].needs.includes('docs'));
  assert.deepEqual(w.jobs.pages.needs, ['gate']); assert.equal(w.jobs.pages.permissions.pages, 'write');
  assert.ok(w.jobs['docs'].steps.some(s => s.uses?.includes('upload-pages-artifact') && s.if.includes('refs/heads/master')));
  assert.ok(w.jobs['docs'].steps.some(s => s.uses?.includes('upload-artifact')));
});
test('duplicate artifact producers and invalid branch names are rejected', () => {
  assert.throws(() => compile({...config, components: {a: {profile: 'generic', options: config.options}, b: {profile: 'generic', options: config.options}}, profile: undefined, options: undefined}), /duplicate artifact/i);
  assert.throws(() => compile({...config, branches: {stable: ["master' || true"]}}), /branch/i);
});
