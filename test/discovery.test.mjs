import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { compile, inspectRepository, parseConfiguration } from '../dist/api/index.js';

const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
const repo = (t, files) => {
  const root = mkdtempSync(join(tmpdir(), 'gha-discovery-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [name, content] of Object.entries(files)) writeFileSync(join(root, name), content);
  return root;
};

test('Python versions follow requires-python bounds', t => {
  const at = spec => inspectRepository(repo(t, { 'pyproject.toml': `[project]\nname = "x"\nrequires-python = "${spec}"\n`, 'uv.lock': '' })).options['python-uv'];
  assert.deepEqual(at('>=3.12').versions, ['3.12', '3.13', '3.14', '3.15']);
  assert.deepEqual(at('>=3.9').versions, ['3.11', '3.12', '3.13', '3.14', '3.15'], 'end-of-life releases are not suggested');
  assert.deepEqual(at('>=3.11,<3.14').versions, ['3.11', '3.12', '3.13']);
  assert.deepEqual(at('~=3.13').versions, ['3.13', '3.14', '3.15']);
  assert.deepEqual(at('~=3.13.1').versions, ['3.13']);
  assert.equal(at('==3.12.*'), undefined, 'unsupported specifiers keep defaults');
  const plain = inspectRepository(repo(t, { 'pyproject.toml': '[project]\nname = "x"\n', 'uv.lock': '' }));
  assert.deepEqual(plain.profiles, ['python-uv']);
  assert.equal(plain.options['python-uv'], undefined);
});

test('npm scripts are selected from package.json in conventional order', t => {
  const root = repo(t, { 'package.json': JSON.stringify({ scripts: { test: 'x', build: 'x', lint: 'x', release: 'x' } }), 'package-lock.json': '{}' });
  const found = inspectRepository(root);
  assert.deepEqual(found.profiles, ['typescript-npm']);
  assert.deepEqual(found.options['typescript-npm'], { scripts: ['build', 'lint', 'test'] });
  assert.equal(inspectRepository(repo(t, { 'package.json': '{"scripts":{"release":"x"}}' })).options['typescript-npm'], undefined);
});

test('Kotlin Multiplatform builds are distinguished from JVM-only builds', t => {
  const gradle = { gradlew: '', 'settings.gradle.kts': '' };
  assert.deepEqual(inspectRepository(repo(t, { ...gradle, 'build.gradle.kts': 'plugins { kotlin("multiplatform") }' })).profiles, ['kotlin-mpp']);
  assert.deepEqual(inspectRepository(repo(t, { ...gradle, 'build.gradle.kts': 'plugins { id("org.jetbrains.kotlin.multiplatform") }' })).profiles, ['kotlin-mpp']);
  assert.deepEqual(inspectRepository(repo(t, { ...gradle, 'build.gradle.kts': 'plugins { kotlin("jvm") }' })).profiles, ['kotlin-jvm']);
});

test('init writes discovered options into a configuration that compiles', t => {
  const root = repo(t, { 'pyproject.toml': '[project]\nrequires-python = ">=3.13"\n', 'uv.lock': '' });
  const r = spawnSync(process.execPath, [cli, 'init', '--root', root, '--config', 'gha.config.yaml'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const config = parseConfiguration(readFileSync(join(root, 'gha.config.yaml'), 'utf8'), 'gha.config.yaml');
  assert.deepEqual(config.options, { versions: ['3.13', '3.14', '3.15'] });
  assert.ok(compile(config).tasks.length);
});
