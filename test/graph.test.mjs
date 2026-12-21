import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { stringify } from 'yaml';

const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
const python = { schemaVersion: 1, profile: 'python-uv', options: { os: ['ubuntu-latest', 'windows-latest'], versions: ['3.13', '3.14'] } };
function graph(t, config, ...args) {
  const root = mkdtempSync(join(tmpdir(), 'gha-gen-mermaid-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  if (typeof config === 'string') copyFileSync(config, join(root, 'gha.config.yaml'));
  else writeFileSync(join(root, 'gha.config.yaml'), stringify(config));
  const r = spawnSync(process.execPath, [cli, 'graph', '--root', root, ...args], { encoding: 'utf8' });
  return r;
}
const ok = r => { assert.equal(r.status, 0, r.stderr); return r.stdout; };

test('graph prints a Mermaid flowchart of workflows, stages and jobs by default (physical preset)', t => {
  const out = ok(graph(t, python));
  assert.match(out, /^flowchart LR$/m);
  assert.doesNotMatch(out, /digraph/);
  assert.match(out, /subgraph wf_ci\["ci\.yml · CI\/CD"\]/);
  assert.match(out, /subgraph wf_ci__Test\["Test"\]/);
  assert.match(out, /job_ci__test_windows\["Windows 2025<br>Python 3\.13–3\.14"\]/);
  assert.match(out, /job_ci__test_ubuntu --> job_ci__gate/);
  assert.match(out, /job_ci__build --> job_ci__test_ubuntu/);
  assert.doesNotMatch(out, /setup-uv/, 'no steps or actions by default');
});

test('logical preset shows stages per workflow, without jobs', t => {
  const out = ok(graph(t, python, '--detail', 'logical'));
  assert.match(out, /subgraph wf_ci\[/);
  assert.match(out, /wf_ci__Build\["Build"\]/);
  assert.match(out, /wf_ci__Build --> wf_ci__Test/);
  assert.match(out, /wf_ci__Test --> wf_ci__Gate/);
  assert.doesNotMatch(out, /job_/);
});

test('detail modifiers add steps and actions with their parameters, or drop levels', t => {
  const out = ok(graph(t, python, '--detail', 'physical,+steps,+actions'));
  assert.match(out, /subgraph job_ci__build\["Build"\]/);
  assert.match(out, /direction TB/);
  assert.match(out, /astral-sh\/setup-uv@v\d/);
  assert.match(out, /cache-dependency-glob: uv\.lock/);
  const flat = ok(graph(t, python, '--detail', 'physical,-workflows,-stages'));
  assert.doesNotMatch(flat, /subgraph/);
  assert.match(flat, /job_ci__test_ubuntu\["Test · Ubuntu [\d.]+ · Python 3\.13–3\.14"\]/);
  const bad = graph(t, python, '--detail', 'physical,+bogus');
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /bogus/);
});

test('publication workflows hang off the calling jobs of the main workflow', t => {
  const out = ok(graph(t, fileURLToPath(new URL('../examples/release-publishing.yaml', import.meta.url))));
  assert.match(out, /subgraph wf_publish_npmjs\["publish-npmjs\.yml/);
  assert.match(out, /job_ci__release --> job_ci__publish_npmjs/);
  assert.match(out, /job_ci__publish_npmjs --> job_publish_npmjs__/);
  const logical = ok(graph(t, fileURLToPath(new URL('../examples/release-publishing.yaml', import.meta.url)), '--detail', 'logical'));
  assert.match(logical, /wf_ci__Release --> wf_ci__Publish/);
  assert.match(logical, /wf_ci__Publish --> wf_publish_npmjs__Publish/);
});
