import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse } from 'yaml';
import { emitYaml, validateWorkflow, expression, compile } from '../dist/api/index.js';
import { referenceConfigs } from './support/configs.mjs';
const workflow = { name: 'CI', on: {push: {}, pull_request: {}}, permissions: {contents: 'read'}, jobs: {
  build: {'runs-on': 'ubuntu-latest', steps: [{name: 'compile', run: 'echo "hello"\nexit 0', env: {FLAG: 'true', VERSION: '3.10'}}]},
  gate: {'runs-on': 'ubuntu-latest', needs: ['build'], steps: [{run: 'true'}]},
}};
test('serializes YAML deterministically without coercing strings or expressions', () => {
  const yaml = emitYaml(workflow);
  assert.equal(emitYaml(workflow), yaml);
  assert.match(yaml, /^jobs:\n {2}build:\n {4}runs-on: ubuntu-latest\n {4}steps:\n {6}- name: compile\n/m, 'idiomatic block style with unquoted plain keys');
  assert.match(yaml, /VERSION: "3\.10"/);
  assert.match(yaml, /FLAG: "true"/);
  assert.match(yaml, /echo "hello"\n\s+exit 0/);
  assert.equal(expression('github.sha'), '${{ github.sha }}');
  assert.throws(() => expression('foo }} bar'), /expression/);
});
test('rejects graph cycles, unknown references and invalid steps', () => {
  assert.doesNotThrow(() => validateWorkflow(workflow));
  const clone = () => structuredClone(workflow);
  let w = clone(); w.jobs.build.needs = ['gate']; assert.throws(() => validateWorkflow(w), /cycle/i);
  w = clone(); w.jobs.gate.needs = ['missing']; assert.throws(() => validateWorkflow(w), /missing/);
  w = clone(); w.jobs.build.steps = [{run: 'true', uses: 'a/b@v1'}]; assert.throws(() => validateWorkflow(w), /exactly one/);
  w = clone(); w.jobs.build.steps = [{id: 'foo', run: 'true'}, {id: 'foo', run: 'true'}]; assert.throws(() => validateWorkflow(w), /duplicate/i);
});
test('strings that YAML 1.1 or 1.2 parsers could coerce survive a round trip unchanged', () => {
  const tricky = ['on', 'off', 'yes', 'no', 'y', 'N', 'true', 'False', 'null', '~', '', ' padded ', '3.10', '0755', '0x1F', '1e3', '1_000', '1:20', '2026-12-04', '.inf', '.NaN', '- item', '#hash', 'a: b', '*alias', '&anchor', '!tag', '%directive', '@at', '`tick', '{x}', '[x]', '"quoted"', "'single'", 'tab\there', 'trailing\n', 'two\n\nblank', '\nleading', 'line\r\nending', '${{ github.sha }}', 'ünïcödé'];
  const value = { name: 'x', on: { push: {} }, permissions: {}, jobs: { j: { 'runs-on': 'u', steps: tricky.map(run => ({ run: run || 'x', env: { V: run } })) } } };
  const text = emitYaml(value);
  for (const version of ['1.1', '1.2']) assert.deepEqual(parse(text, { version }), value, `YAML ${version}`);
});
test('every generated reference workflow round-trips through YAML 1.1 and 1.2 parsers', () => {
  for (const { name, config } of referenceConfigs()) {
    const { workflow } = compile(config);
    const expected = JSON.parse(JSON.stringify(workflow));
    for (const version of ['1.1', '1.2']) assert.deepEqual(parse(emitYaml(workflow), { version }), expected, `${name} as YAML ${version}`);
  }
});
test('generated jobs and steps use a conventional key order, descriptive names and no redundant defaults', () => {
  const stepOrder = ['name', 'id', 'if', 'uses', 'run', 'shell', 'working-directory', 'env', 'with', 'continue-on-error'];
  const jobOrder = ['name', 'runs-on', 'needs', 'if', 'strategy', 'permissions', 'environment', 'concurrency', 'outputs', 'timeout-minutes', 'steps', 'uses', 'with', 'secrets'];
  const ordered = (keys, order) => keys.every((k, i) => i === 0 || order.indexOf(keys[i - 1]) < order.indexOf(k));
  for (const { name, config } of referenceConfigs()) {
    for (const [id, job] of Object.entries(compile(config).workflow.jobs)) {
      assert.ok(ordered(Object.keys(job), jobOrder), `${name}/${id}: ${Object.keys(job)}`);
      for (const step of job.steps ?? []) {
        assert.ok(ordered(Object.keys(step), stepOrder), `${name}/${id}: ${Object.keys(step)}`);
        assert.notEqual(step['working-directory'], '.', `${name}/${id}`);
        assert.doesNotMatch(step.name ?? '', /: step \d+$/, `${name}/${id}: uninformative step name`);
      }
    }
  }
  const { workflow } = compile({ schemaVersion: 1, profile: 'generic', options: { commands: ['make ci', 'printf "%s\\n" one two\nsecond line'] } });
  assert.deepEqual(workflow.jobs.test.steps.slice(1, 3).map(s => s.name), ['make ci', 'printf "%s\\n" one two …']);
});
test('generated steps never contain empty env or with maps', () => {
  for (const { name, config } of referenceConfigs())
    for (const [id, job] of Object.entries(compile(config).workflow.jobs))
      for (const step of job.steps ?? [])
        for (const key of ['env', 'with']) assert.ok(step[key] === undefined || Object.keys(step[key]).length, `${name}/${id}: empty ${key} in ${step.name}`);
});
