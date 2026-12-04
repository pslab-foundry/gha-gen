import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compile, emitYaml, parseConfiguration } from '../dist/api/index.js';

const yaml = `# Comments are allowed in YAML configurations
schemaVersion: 1
profile: python-uv
options:
  versions: ['3.10', '3.12']
  coverage: false
branches:
  stable: [main]
`;
const json = { schemaVersion: 1, profile: 'python-uv', options: { versions: ['3.10', '3.12'], coverage: false }, branches: { stable: ['main'] } };

test('YAML and JSON configurations are equivalent inputs', () => {
  assert.deepEqual(parseConfiguration(yaml, 'gha.config.yaml'), json);
  assert.deepEqual(parseConfiguration(yaml, 'gha.config.yml'), json);
  assert.deepEqual(parseConfiguration(JSON.stringify(json), 'gha.config.json'), json);
  assert.equal(emitYaml(compile(parseConfiguration(yaml, 'gha.config.yaml')).workflow), emitYaml(compile(json).workflow));
});

test('the format is selected by file extension', () => {
  assert.throws(() => parseConfiguration('{}', 'gha.config.toml'), /extension/i);
  assert.throws(() => parseConfiguration('schemaVersion: 1', 'gha.config.json'), /JSON/);
});

test('YAML uses the 1.2 core schema and never coerces yes/no/on/off', () => {
  const parsed = parseConfiguration('schemaVersion: 1\nmergeQueue: yes\nname: on\n', 'c.yaml');
  assert.equal(parsed.mergeQueue, 'yes');
  assert.equal(parsed.name, 'on');
  assert.throws(() => compile({ ...parsed, profile: 'generic', options: { commands: ['true'] } }), /mergeQueue: expected boolean/);
});

test('numbers where strings are expected suggest quoting, e.g. unquoted Python 3.10', () => {
  const parsed = parseConfiguration('schemaVersion: 1\nprofile: python-uv\noptions:\n  versions: [3.10]\n', 'c.yaml');
  assert.deepEqual(parsed.options.versions, [3.1]);
  assert.throws(() => compile(parsed), /got number 3\.1.*quote/i);
});

test('YAML ambiguity and resource abuse are rejected', () => {
  assert.throws(() => parseConfiguration('schemaVersion: 1\nschemaVersion: 1\n', 'c.yaml'), /duplicate|unique/i);
  assert.throws(() => parseConfiguration('schemaVersion: 1\n---\nschemaVersion: 1\n', 'c.yaml'), /document/i);
  assert.throws(() => parseConfiguration('schemaVersion: !!js/function "x"\n', 'c.yaml'), /tag/i);
  assert.throws(() => parseConfiguration('a: [', 'c.yaml'), /c\.yaml/);
  const laughs = ['a: &a [x, x, x, x, x, x, x, x, x]'];
  for (let i = 1; i < 9; i++) laughs.push(`${String.fromCharCode(97 + i)}: &${String.fromCharCode(97 + i)} [${Array(9).fill('*' + String.fromCharCode(96 + i)).join(', ')}]`);
  assert.throws(() => parseConfiguration(laughs.join('\n'), 'c.yaml'), /alias/i);
  assert.throws(() => parseConfiguration('- 1\n', 'c.yaml'), /mapping|object/i);
});

test('reserved prototype keys survive parsing and are rejected by validation', () => {
  const parsed = parseConfiguration('schemaVersion: 1\nprofile: generic\noptions:\n  commands: [x]\n  __proto__: {polluted: true}\n', 'c.yaml');
  assert.equal({}.polluted, undefined);
  assert.ok(Object.hasOwn(parsed.options, '__proto__'));
  assert.throws(() => compile(parsed), /reserved key/);
});

