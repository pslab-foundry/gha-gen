// This repository's Renovate configuration is generated like any other (renovate setting of gha.config.yaml), and
// Renovate must see every pin and release that lives outside the files its built-in managers scan.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { pinnedVersions, runnerImages } from '../dist/internal/compiler/catalog.js';
import { latestReleases } from '../dist/internal/compiler/runtimes.js';

const read = file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const renovate = JSON.parse(read('.github/renovate.json5').split('\n').filter(l => !l.startsWith('//')).join('\n'));
const regex = pattern => new RegExp(pattern.slice(1, -1));
function captures(file) {
  const text = read(file);
  const managers = renovate.customManagers.filter(m => m.managerFilePatterns.some(p => regex(p).test(file)));
  return managers.flatMap(m => m.matchStrings.flatMap(s => [...text.matchAll(new RegExp(s, 'g'))].map(x => ({ depName: m.depNameTemplate, ...x.groups, datasource: m.datasourceTemplate }))));
}
/** The release an update to `version` of `depName` may reach, by the rules for the repository's catalog file. */
const allowed = (file, depName, version) => renovate.packageRules.filter(r => (!r.matchFileNames || r.matchFileNames.includes(file)) && r.matchDepNames?.includes(depName) && r.matchCurrentValue && regex(r.matchCurrentValue).test(version)).map(r => r.allowedVersions);

test('this repository uses the generated Renovate configuration, which ignores the lock', () => {
  assert.equal(existsSync(new URL('../renovate.json', import.meta.url)), false, 'a root renovate.json would take precedence');
  assert.ok(renovate.extends.includes(':semanticCommits'));
  assert.deepEqual(renovate.ignorePaths, ['.github/gha-gen.lock.yaml']);
});

test('Renovate tracks every catalog pin by release tag and digest', () => {
  const found = captures('src/internal/compiler/catalog.ts').filter(f => f.datasource === 'github-tags');
  assert.equal(found.length, pinnedVersions.size);
  for (const [ref, tag] of pinnedVersions) {
    const [path, sha] = ref.split('@');
    const repo = path.split('/').slice(0, 2).join('/');
    assert.ok(found.some(f => f.depName === repo && f.currentValue === tag && f.currentDigest === sha), ref);
  }
});

test('Renovate tracks SHA-pinned setup actions in the self-hosting configuration', () => {
  assert.deepEqual(captures('gha.config.yaml').map(({ depName, currentValue }) => [depName, currentValue]), [['astral-sh/setup-uv', 'v10.4.0']]);
});

test('Renovate keeps the runtime catalog at the latest release of each line, never moving to another line', () => {
  const file = 'src/internal/compiler/runtimes.ts';
  const found = captures(file);
  for (const [runtime, datasource] of [['node', 'node-version'], ['python', 'python-version']])
    for (const [line, latest] of Object.entries(latestReleases[runtime])) {
      assert.ok(found.some(f => f.depName === runtime && f.currentValue === latest && f.datasource === datasource), `${runtime} ${latest}`);
      assert.deepEqual(allowed(file, runtime, latest), [`/^${line.replace('.', '\\.')}\\./`], `${runtime} ${line} stays on its line`);
    }
  assert.equal(found.length, Object.values(latestReleases).flatMap(Object.values).length);
});

test('Renovate keeps the images of floating runner labels current', () => {
  const found = captures('src/internal/compiler/catalog.ts').filter(f => f.datasource === 'github-runners');
  for (const [label, image] of Object.entries(runnerImages))
    assert.ok(found.some(f => image === `${f.depName}-${f.currentValue}${label.match(/-x?large$/)?.[0] ?? ''}`), `${label}: ${image}`);
});
