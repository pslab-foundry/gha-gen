// Deployments link to what they deployed: the Pages job to the published site, and a publication to the `url`
// its destination gives, where {tag} stands for the released tag.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse } from 'yaml';
import { generateFiles } from '../dist/api/index.js';

const config = (publish, documentation) => ({
  schemaVersion: 1,
  branches: { stable: ['main'] },
  components: { web: { profile: 'node-npm', path: 'web', options: { os: ['ubuntu-latest'], versions: ['24'] } } },
  ...(documentation ? { documentation } : {}),
  release: { provider: 'semantic-release', managed: true, publish },
});

test('the Pages deployment links to the deployed site', () => {
  const files = generateFiles(config({}, { command: 'npm run docs', path: 'site', pages: true }));
  const deploy = parse(files['.github/workflows/ci.yml']).jobs.pages;
  assert.deepEqual(deploy.environment, { name: 'github-pages', url: '${{ steps.deployment.outputs.page_url }}' });
  assert.equal(deploy.steps.find(s => s.name === 'Deploy site').id, 'deployment');
});

test('a destination url, with {tag} replaced, links its deployment', () => {
  const files = generateFiles(config({
    npmjs: { type: 'npm', component: 'web', url: 'https://www.npmjs.com/package/web/v/{tag}' },
    plain: { type: 'command', command: 'true' },
  }));
  const job = name => parse(files[`.github/workflows/publish-${name}.yml`]).jobs.publish;
  assert.deepEqual(job('npmjs').environment, { name: 'npmjs', url: 'https://www.npmjs.com/package/web/v/${{ inputs.tag }}' });
  assert.equal(job('plain').environment, 'plain');
});

test('a destination url must be a plain https URL', () => {
  for (const url of ['http://example.com', 'https://example.com/${{ github.token }}', 'https://example.com/{version}', 'https://exa mple.com'])
    assert.throws(() => generateFiles(config({ x: { type: 'command', command: 'true', url } })), /publish x: url/, url);
});
