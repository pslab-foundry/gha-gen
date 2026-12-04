import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emitYaml, validateWorkflow, expression } from '../dist/api/index.js';
const workflow = { name: 'CI', on: {push: {}, pull_request: {}}, permissions: {'contents':'read'}, jobs: {
  build: {'runs-on':'ubuntu-latest', steps:[{name:'compile',run:'echo "hello"\nexit 0',env:{FLAG:'true',VERSION:'3.10'}}]},
  gate: {'runs-on':'ubuntu-latest',needs:['build'],steps:[{run:'true'}]}
}};
test('serializes YAML deterministically without coercing strings or expressions', () => {
  const yaml=emitYaml(workflow);
  assert.equal(emitYaml(workflow),yaml);
  assert.match(yaml,/"on":/);
  assert.match(yaml,/"VERSION": "3\.10"/);
  assert.match(yaml,/"FLAG": "true"/);
  assert.match(yaml,/echo \\"hello\\"\\nexit 0/);
  assert.equal(expression('github.sha'), '${{ github.sha }}');
  assert.throws(()=>expression('foo }} bar'),/expression/);
});
test('rejects graph cycles, unknown references and invalid steps',()=>{
  assert.doesNotThrow(()=>validateWorkflow(workflow));
  const clone=()=>structuredClone(workflow);
  let w=clone(); w.jobs.build.needs=['gate']; assert.throws(()=>validateWorkflow(w),/cycle/i);
  w=clone(); w.jobs.gate.needs=['missing']; assert.throws(()=>validateWorkflow(w),/missing/);
  w=clone(); w.jobs.build.steps=[{run:'true',uses:'a/b@v1'}]; assert.throws(()=>validateWorkflow(w),/exactly one/);
  w=clone(); w.jobs.build.steps=[{id:'foo',run:'true'},{id:'foo',run:'true'}]; assert.throws(()=>validateWorkflow(w),/duplicate/i);
});
