// Floating runner labels are resolved when generating, so a workflow keeps running on the image it was generated for.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compile } from '../dist/api/index.js';
import { referenceConfigs } from './support/configs.mjs';

const runsOn = config => Object.values(compile(config).workflow.jobs).map(j => j['runs-on']);

test('no generated job runs on a floating -latest label', () => {
  for (const { name, config } of referenceConfigs())
    for (const label of runsOn(config)) assert.doesNotMatch(String(label), /latest/, `${name}: ${label}`);
});

test('-latest labels resolve to the concrete image they currently select; concrete and custom labels pass through', () => {
  const labels = runsOn({ schemaVersion: 1, profile: 'node-npm', options: { os: ['ubuntu-latest', 'windows-latest', 'macos-latest', 'macos-latest-large', 'ubuntu-22.04', 'self-hosted'], versions: ['24'] } });
  for (const label of ['ubuntu-26.04', 'windows-2025', 'macos-26', 'macos-26-large', 'ubuntu-22.04', 'self-hosted']) assert.ok(labels.includes(label), `${label} in ${labels}`);
  assert.ok(runsOn({ schemaVersion: 1, profile: 'generic', options: { commands: ['true'] } }).every(l => l === 'ubuntu-26.04'));
});

test('unknown -latest labels are rejected rather than left floating', () => {
  assert.throws(() => compile({ schemaVersion: 1, profile: 'generic', options: { runner: 'fedora-latest', commands: ['true'] } }), /fedora-latest/);
});
