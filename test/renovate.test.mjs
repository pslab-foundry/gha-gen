// Renovate must see every SHA pin that lives outside the files its built-in managers scan.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pinnedVersions } from '../dist/internal/compiler/catalog.js';

const renovate = JSON.parse(readFileSync(new URL('../renovate.json', import.meta.url), 'utf8'));
function captures(file) {
  const text = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
  const managers = (renovate.customManagers ?? []).filter(m => m.managerFilePatterns.some(p => p.slice(1, -1) && new RegExp(p.slice(1, -1)).test(file)));
  return managers.flatMap(m => m.matchStrings.flatMap(s => [...text.matchAll(new RegExp(s, 'g'))].map(x => ({ ...x.groups, datasource: m.datasourceTemplate }))));
}

test('Renovate tracks every catalog pin by release tag and digest', () => {
  const found = captures('src/internal/compiler/catalog.ts');
  assert.equal(found.length, pinnedVersions.size);
  for (const [ref, tag] of pinnedVersions) {
    const [path, sha] = ref.split('@');
    const repo = path.split('/').slice(0, 2).join('/');
    assert.ok(found.some(f => f.depName === repo && f.currentValue === tag && f.currentDigest === sha && f.datasource === 'github-tags'), ref);
  }
});

test('Renovate tracks SHA-pinned setup actions in the self-hosting configuration', () => {
  assert.deepEqual(captures('gha.config.yaml').map(({ depName, currentValue }) => [depName, currentValue]), [['astral-sh/setup-uv', 'v10.4.0']]);
});

test('Renovate updates only action pins in this repository\'s generated workflows, and ignores the lock', () => {
  const rule = renovate.packageRules.find(r => r.enabled === false && r.matchManagers?.includes('github-actions'));
  assert.deepEqual(rule?.matchDepTypes.toSorted(), ['github-runner', 'uses-with']);
  assert.ok(rule.matchFileNames.includes('.github/workflows/ci.yml'));
  assert.deepEqual(renovate.ignorePaths, ['.github/gha-gen.lock.yaml']);
});
