import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync, readFileSync} from 'node:fs';
import {compile, emitYaml, generateFiles, parseConfiguration} from '../dist/api/index.js';
const dir = new URL('../examples/', import.meta.url);
const files = readdirSync(dir).filter(f => /\.(json|ya?ml)$/.test(f)).sort();
const load = file => parseConfiguration(readFileSync(new URL(file, dir), 'utf8'), file);
const read = name => load(files.find(f => f.replace(/\.(json|ya?ml)$/, '') === name));
test('examples include YAML configurations', () => { assert.ok(files.some(f => /\.ya?ml$/.test(f))); });
for (const file of files)test(`reference example ${file} compiles deterministically`, () => {
  const cfg = load(file); const result = compile(cfg);
  assert.equal(emitYaml(result.workflow), emitYaml(compile(cfg).workflow));
  assert.ok(result.tasks.length); assert.equal(result.plan.jobs.flatMap(j => j.tasks).length, result.tasks.length);
  assert.ok(result.workflow.jobs['gate']); assert.ok(Object.values(result.workflow.jobs).every(j => j.uses || j.steps.length));
});
test('kt-math retains 30 logical compatibility checks, Python retains 12', () => {
  const m = compile(read('kt-math')); assert.equal(m.tasks.filter(t => ['jvm', 'kotlin-js', 'kotlin-native'].includes(t.family)).length, 30);
  const p = compile(read('python-uv')); assert.equal(p.tasks.filter(t => t.stage === 'test').length, 12); assert.equal(p.plan.jobs.length, 4);
});
test('minimal generated workflow matches a reviewed golden file', () => {
  const config = {schemaVersion: 1, profile: 'generic', options: {commands: ['echo hello']}};
  assert.equal(generateFiles(config)['.github/workflows/ci.yml'], readFileSync(new URL('golden/minimal.yml', import.meta.url), 'utf8'));
});
test('catalog actions are pinned to full commit SHAs and annotated with their release tag', () => {
  const text = generateFiles({schemaVersion: 1, profile: 'python-uv', options: {os: ['ubuntu-latest'], versions: ['3.12']}})['.github/workflows/ci.yml'];
  const uses = [...text.matchAll(/uses: (\S+)(.*)$/gm)]; assert.ok(uses.length);
  for (const [, ref, rest] of uses) { assert.match(ref, /@[0-9a-f]{40}$/); assert.match(rest, /^ # v?\d+\.\d+\.\d+$/); }
  assert.equal(Object.values(parseConfiguration(text.split('\n').slice(1).join('\n'), 'w.yaml').jobs)[0].steps[0].uses.includes('#'), false);
});
