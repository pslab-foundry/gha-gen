import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, writeFileSync, readFileSync, rmSync, existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {parseConfiguration} from '../dist/api/index.js';
import {parse} from 'yaml';
const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
const run = (root, ...args) => spawnSync(process.execPath, [cli, ...args, '--root', root], {encoding: 'utf8'});
test('CLI initializes, previews, generates, checks and detects drift', t => {
  const root = mkdtempSync(join(tmpdir(), 'gha-cli-')); t.after(() => rmSync(root, {recursive: true, force: true})); writeFileSync(join(root, 'pyproject.toml'), '[project]\nname="test"\n'); writeFileSync(join(root, 'uv.lock'), '');
  assert.equal(run(root, 'inspect').status, 0); assert.match(run(root, 'inspect').stdout, /python-uv/);
  assert.equal(parse(run(root, 'inspect').stdout).profiles[0], 'python-uv', 'inspect prints YAML');
  assert.equal(run(root, 'init').status, 0); const config = parse(readFileSync(join(root, 'gha.config.yaml'), 'utf8')); assert.equal(config.profile, 'python-uv', 'init writes YAML by default');
  assert.equal(run(root, 'check').status, 1); assert.match(run(root, 'diff').stdout, /create/);
  assert.equal(run(root, 'generate').status, 0); assert.equal(run(root, 'check').status, 0);
  assert.equal(run(root, 'validate').status, 0); assert.match(run(root, 'explain').stdout, /logical tasks/);
  assert.ok(parse(run(root, 'plan').stdout).jobs.length, 'plan prints YAML');
  assert.ok(existsSync(join(root, '.github/gha-gen.lock.yaml'))); assert.equal(existsSync(join(root, '.github/gha-gen.lock.json')), false);
  config.name = 'Different'; writeFileSync(join(root, 'gha.config.yaml'), JSON.stringify(config)); assert.equal(run(root, 'check').status, 1); assert.equal(run(root, 'generate').status, 0); assert.equal(run(root, 'check').status, 0);
});
test('CLI discovers YAML configuration and rejects ambiguous configuration files', t => {
  const root = mkdtempSync(join(tmpdir(), 'gha-cli-yaml-')); t.after(() => rmSync(root, {recursive: true, force: true}));
  assert.equal(run(root, 'init', '--profile', 'generic', '--config', 'gha.config.yaml').status, 0);
  const text = readFileSync(join(root, 'gha.config.yaml'), 'utf8'); assert.equal(parseConfiguration(text, 'gha.config.yaml').profile, 'generic'); assert.doesNotMatch(text, /^\s*\{/);
  assert.equal(run(root, 'generate').status, 0); assert.equal(run(root, 'check').status, 0);
  assert.doesNotMatch(readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8'), /gha\.config\.json/);
  writeFileSync(join(root, 'gha.config.yaml'), text.replace('echo configure-me', 'echo changed')); assert.equal(run(root, 'check').status, 1);
  writeFileSync(join(root, 'gha.config.json'), '{"schemaVersion":1,"profile":"generic","options":{"commands":["true"]}}');
  const ambiguous = run(root, 'check'); assert.equal(ambiguous.status, 1); assert.match(ambiguous.stderr, /multiple configuration files/i);
  assert.equal(run(root, 'check', '--config', 'gha.config.json').status, 1); assert.equal(run(root, 'generate', '--config', 'gha.config.json').status, 0);
});

test('--script-width overrides the configured script width for generate, diff and check', t => {
  const root = mkdtempSync(join(tmpdir(), 'gha-cli-')); t.after(() => rmSync(root, {recursive: true, force: true}));
  const command = `echo ${'x'.repeat(95)}`;
  writeFileSync(join(root, 'gha.config.yaml'), `schemaVersion: 1\nprofile: generic\noptions:\n  commands: ['${command}']\n`);
  assert.equal(run(root, 'generate', '--script-width', '200').status, 0);
  assert.match(readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8'), new RegExp(`run: ${command}`), 'kept inline');
  assert.equal(run(root, 'check', '--script-width', '200').status, 0);
  assert.equal(run(root, 'check').status, 1, 'the configured width (80) would move it to a script');
  assert.match(run(root, 'diff').stdout, /\.github\/scripts\//);
  const bad = run(root, 'check', '--script-width', 'wide');
  assert.equal(bad.status, 1); assert.match(bad.stderr, /--script-width/);
});
