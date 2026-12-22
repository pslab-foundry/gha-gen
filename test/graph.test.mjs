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
  assert.match(out, /subgraph wf_ci\["📄 ci\.yml · CI\/CD"\]/);
  assert.match(out, /subgraph wf_ci__Test\["🧪 Test"\]/);
  assert.match(out, /job_ci__test_windows\("⚙️ Windows 2025<br>Python 3\.13–3\.14<br>⏱ wave 2<br>▸ \d+ steps"\)/, 'jobs are rounded cards that tell when they run and what expanding them shows');
  assert.match(out, /^ {2}classDef stage_Test /m, 'stages have their own colours');
  assert.match(out, /^ {2}class [\w,]*job_ci__test_windows[\w,]* stage_Test$/m);
  assert.match(out, /job_ci__test_ubuntu --> job_ci__gate/);
  assert.match(out, /job_ci__build --> job_ci__test_ubuntu/);
  assert.doesNotMatch(out, /setup-uv/, 'no steps or actions by default');
});

test('logical preset shows stages per workflow, without jobs', t => {
  const out = ok(graph(t, python, '--detail', 'logical'));
  assert.match(out, /subgraph wf_ci\[/);
  assert.match(out, /wf_ci__Build\(\["🔨 Build<br>▸ 1 job"\]\)/);
  assert.match(out, /wf_ci__Build --> wf_ci__Test/);
  assert.match(out, /wf_ci__Test --> wf_ci__Gate/);
  assert.doesNotMatch(out, /job_/);
});

test('detail modifiers add steps and actions with their parameters, or drop levels', t => {
  const out = ok(graph(t, python, '--detail', 'physical,+steps,+actions'));
  assert.match(out, /subgraph job_ci__build\["⚙️ Build"\]/);
  assert.match(out, /job_ci__build__s1\["🧩 Set up uv<br>astral-sh\/setup-uv@v\d/, 'action steps');
  assert.match(out, /job_ci__build__s2\["▶️ Sync/, 'command steps');
  assert.match(out, /direction TB/);
  assert.match(out, /astral-sh\/setup-uv@v\d/);
  assert.match(out, /cache-dependency-glob: uv\.lock/);
  const flat = ok(graph(t, python, '--detail', 'physical,-workflows,-stages'));
  assert.doesNotMatch(flat, /subgraph/);
  assert.match(flat, /job_ci__test_ubuntu\("⚙️ Test · Ubuntu [\d.]+ · Python 3\.13–3\.14/);
  const bad = graph(t, python, '--detail', 'physical,+bogus');
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /bogus/);
});

test('publication workflows hang off the calling jobs of the main workflow', t => {
  const out = ok(graph(t, fileURLToPath(new URL('../examples/release-publishing.yaml', import.meta.url))));
  assert.match(out, /subgraph wf_publish_npmjs\["📄 publish-npmjs\.yml/);
  assert.match(out, /job_ci__release --> job_ci__publish_npmjs/);
  assert.match(out, /job_ci__publish_npmjs --> job_publish_npmjs__/);
  const logical = ok(graph(t, fileURLToPath(new URL('../examples/release-publishing.yaml', import.meta.url)), '--detail', 'logical'));
  assert.match(logical, /wf_ci__Release --> wf_ci__Publish/);
  assert.match(logical, /wf_ci__Publish --> wf_publish_npmjs__Publish/);
});

test('--expand opens one block by one level and --expand on an open block collapses it, leaving the others alone', t => {
  const logical = ok(graph(t, python, '--detail', 'logical', '--expand', 'wf_ci__Test'));
  assert.match(logical, /subgraph wf_ci__Test\["🧪 Test"\]/);
  assert.match(logical, /job_ci__test_ubuntu\("⚙️ Ubuntu/, 'the stage shows its jobs');
  assert.doesNotMatch(logical, /job_ci__test_ubuntu__s0/, 'but not their steps');
  assert.doesNotMatch(logical, /job_ci__build/, 'other stages stay closed');
  assert.match(logical, /wf_ci__Build --> job_ci__test_ubuntu/);
  const deeper = ok(graph(t, python, '--detail', 'logical', '--expand', 'wf_ci__Test,job_ci__test_ubuntu'));
  assert.match(deeper, /job_ci__test_ubuntu__s0\[/);
  assert.doesNotMatch(deeper, /job_ci__test_windows__s0/);
  const collapsed = ok(graph(t, python, '--expand', 'wf_ci__Test'));
  assert.match(collapsed, /wf_ci__Test\(\["🧪 Test<br>▸ 2 jobs"\]\)/);
  assert.doesNotMatch(collapsed, /job_ci__test_ubuntu/);
  assert.match(collapsed, /job_ci__build --> wf_ci__Test/);
  assert.match(collapsed, /wf_ci__Test --> job_ci__gate/);
  const step = ok(graph(t, python, '--detail', 'physical,+steps', '--expand', 'job_ci__build__s1'));
  assert.match(step, /job_ci__build__s1\["🧩 Set up uv<br>astral-sh\/setup-uv@v[\d.]+<br>enable-cache: true/, 'a step opens onto its action and inputs');
  assert.doesNotMatch(step, /job_ci__test_ubuntu__s1\["[^"]*enable-cache/);
});

test('graph shows which jobs run in parallel: their wave, and matrix jobs as stacked cards with their cell count', t => {
  const out = ok(graph(t, fileURLToPath(new URL('../examples/matrix.yaml', import.meta.url))));
  assert.match(out, /job_ci__build_jvm\("⚙️ jvm<br>⏱ wave 1<br>▸ 3 steps"\)/);
  assert.match(out, /job_ci__test_jvm\("⚙️ jvm<br>[^"]*<br>⏱ wave 2 · ×4 in parallel<br>▸ 3 steps"\)/);
  assert.match(out, /job_ci__gate\("⚙️ Gate<br>⏱ wave 3<br>/);
  assert.match(out, /^ {2}job_ci__test_jvm@\{ shape: procs \}$/m, 'matrix jobs are stacked cards');
  assert.doesNotMatch(out, /job_ci__gate@\{/);
});

test('jobs whose ids read the same once slugged still get blocks of their own', t => {
  const config = { ...python, options: { ...python.options, versions: ['3.13'] }, execution: { groups: { 'tests-a': ['test.ubuntu*'], tests_a: ['test.windows*'] } } };
  const ids = [...ok(graph(t, config)).matchAll(/^\s+(job_ci__tests_a\w*)\(/gm)].map(m => m[1]);
  assert.equal(ids.length, 2);
  assert.equal(new Set(ids).size, 2, ids.join());
});

test('jobs needing a reusable-workflow call wait for the called workflow to finish', t => {
  const out = ok(graph(t, fileURLToPath(new URL('../gha.config.yaml', import.meta.url))));
  const wave = id => Number(new RegExp(`${id}\\("[^"]*⏱ wave (\\d+)`).exec(out)?.[1]);
  assert.ok(wave('job_publish_npmjs__publish') > wave('job_ci__publish_npmjs'), 'the called jobs start after the call');
  assert.ok(wave('job_ci__release_summary') > wave('job_publish_npmjs__publish'), 'the summary waits for publication');
});

test('the release dry run is staged with the release', t => {
  const config = { ...python, branches: { stable: ['main'] }, release: { provider: 'semantic-release', managed: true, dryRun: true } };
  const out = ok(graph(t, config));
  assert.match(out, /subgraph wf_ci__Release\[[^\n]*\n[^]*?job_ci__release_dry_run\(/);
  assert.doesNotMatch(out, /wf_ci__Other/);
});
