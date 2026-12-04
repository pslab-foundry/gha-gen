import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync,readFileSync} from 'node:fs';
import {compile,emitYaml,generateFiles} from '../dist/api/index.js';
const dir=new URL('../examples/',import.meta.url);
const read=name=>JSON.parse(readFileSync(new URL(name+'.json',dir),'utf8'));
for(const file of readdirSync(dir).filter(f=>f.endsWith('.json')).sort())test(`reference example ${file} compiles deterministically`,()=>{
 const cfg=read(file.slice(0,-5));const result=compile(cfg);
 assert.equal(emitYaml(result.workflow),emitYaml(compile(cfg).workflow));
 assert.ok(result.tasks.length);assert.equal(result.plan.jobs.flatMap(j=>j.tasks).length,result.tasks.length);
 assert.ok(result.workflow.jobs['ci-gate']);assert.ok(Object.values(result.workflow.jobs).every(j=>j.steps.length));
});
test('kt-math retains 30 logical compatibility checks, Python retains 12',()=>{
 const m=compile(read('kt-math'));assert.equal(m.tasks.filter(t=>['jvm','kotlin-js','kotlin-native'].includes(t.family)).length,30);
 const p=compile(read('python-uv'));assert.equal(p.tasks.filter(t=>t.id.includes('_test_')).length,12);assert.equal(p.plan.jobs.length,3);
});
test('minimal generated workflow matches a reviewed golden file',()=>{
 const config={schemaVersion:1,profile:'generic',options:{commands:['echo hello']}};
 assert.equal(generateFiles(config)['.github/workflows/ci.yml'],readFileSync(new URL('golden/minimal.yml',import.meta.url),'utf8'));
});
