import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import Ajv2020 from 'ajv/dist/2020.js';
import { referenceConfigs } from './support/configs.mjs';

const schema = JSON.parse(readFileSync(new URL('../schemas/config.schema.json', import.meta.url), 'utf8'));
const validate = new Ajv2020({ allErrors: true, strict: false }).compile(schema);

test('the configuration schema accepts every reference configuration', () => {
  for (const { name, config } of referenceConfigs()) assert.ok(validate(config), `${name}: ${JSON.stringify(validate.errors)}`);
});

test('the configuration schema rejects unknown fields and invalid execution settings', () => {
  const base = { schemaVersion: 1, profile: 'generic' };
  for (const bad of [{ ...base, typo: true }, { ...base, execution: { strategy: 'fast' } }, { ...base, execution: { timeoutMinutes: 0 } }, { schemaVersion: 2, profile: 'generic' }])
    assert.equal(validate(bad), false, JSON.stringify(bad));
  assert.ok(validate({ ...base, execution: { strategy: 'compact', failFast: true, cancelSuperseded: false, timeoutMinutes: 30 } }), JSON.stringify(validate.errors));
});

test('the configuration schema accepts a Renovate switch or settings object', () => {
  const base = { schemaVersion: 1, profile: 'generic' };
  for (const renovate of [true, false, { extends: ['config:best-practices'] }]) assert.ok(validate({ ...base, renovate }), JSON.stringify(validate.errors));
  assert.equal(validate({ ...base, renovate: 'yes' }), false);
});

test('the configuration schema accepts expected failure patterns', () => {
  const base = { schemaVersion: 1, profile: 'generic' };
  assert.ok(validate({ ...base, execution: { expectedFailures: ['py_test_windows*'] } }), JSON.stringify(validate.errors));
  assert.equal(validate({ ...base, execution: { expectedFailures: 'py_*' } }), false);
});

test('the configuration schema accepts per-job timeouts', () => {
  const base = { schemaVersion: 1, profile: 'generic' };
  assert.ok(validate({ ...base, execution: { timeouts: { 'py_*': 30 } } }), JSON.stringify(validate.errors));
  assert.equal(validate({ ...base, execution: { timeouts: { 'py_*': 0 } } }), false);
});

test('the configuration schema accepts which pull requests to validate', () => {
  const base = { schemaVersion: 1, profile: 'generic' };
  for (const pullRequests of ['external', 'all']) assert.ok(validate({ ...base, pullRequests }), JSON.stringify(validate.errors));
  assert.equal(validate({ ...base, pullRequests: 'forks' }), false);
});

test('the configuration schema accepts a managed release dry run', () => {
  const base = { schemaVersion: 1, profile: 'generic', release: { provider: 'semantic-release', managed: true } };
  assert.ok(validate({ ...base, release: { ...base.release, dryRun: true } }), JSON.stringify(validate.errors));
  assert.equal(validate({ ...base, release: { ...base.release, dryRun: 'yes' } }), false);
});

test('the configuration schema accepts the version property of Gradle publications', () => {
  const gradle = { type: 'gradle', component: 'jvm', tasks: ['publish'] };
  const with_ = destination => ({ schemaVersion: 1, profile: 'kotlin-jvm', release: { provider: 'semantic-release', managed: true, publish: { central: destination } } });
  assert.ok(validate(with_({ ...gradle, versionProperty: 'forceVersion' })), JSON.stringify(validate.errors));
  assert.equal(validate(with_({ ...gradle, versionProperty: 'x y' })), false);
});

test('the configuration schema accepts the script width', () => {
  const base = { schemaVersion: 1, profile: 'generic' };
  assert.ok(validate({ ...base, scripts: { width: 120 } }), JSON.stringify(validate.errors));
  for (const width of [0, 'wide', 1.5]) assert.equal(validate({ ...base, scripts: { width } }), false, String(width));
});

test('the configuration schema accepts what a component needs', () => {
  const config = needs => ({ schemaVersion: 1, components: { a: { profile: 'generic' }, b: { profile: 'generic', needs } } });
  assert.ok(validate(config(['a'])), JSON.stringify(validate.errors));
  assert.equal(validate(config('a')), false);
});
