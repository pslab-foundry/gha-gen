import {test} from 'node:test';
import assert from 'node:assert/strict';
import {compile, selectValidation} from '../dist/api/index.js';
const config={schemaVersion:1,profile:'generic',options:{commands:['make ci']},changes:{ignore:['README.md','notes/**']}};
test('skip only complete, nonempty lists of ignored paths; renamed sources must both be ignored',()=>{
 assert.equal(selectValidation([{filename:'README.md'},{filename:'notes/log.md'}],['README.md','notes/**']),false);
 assert.equal(selectValidation([{filename:'README.md',previous_filename:'src/code.ts'}],['README.md','notes/**']),true);
 assert.equal(selectValidation([{filename:'notes2/log.md'}],['notes/**']),true);
 assert.equal(selectValidation([],['README.md']),true);
 assert.equal(selectValidation(Array.from({length:300},()=>({filename:'README.md'})),['README.md']),true);
 assert.equal(selectValidation(null,['README.md']),true);
 assert.equal(selectValidation([{filename:42}],['README.md']),true);
});
test('change-aware workflow always runs dispatcher and gate; skipped jobs count only under explicit policy',()=>{
 const {workflow:w}=compile({...config,release:{provider:'semantic-release'},documentation:{command:'make docs',path:'site',pages:true}});
 assert.deepEqual(w.on.push,{branches:['master','main']});assert.deepEqual(w.on.pull_request,{});
 assert.ok(w.jobs.dispatch.outputs.run.includes('steps.changes.outputs.run'));
 assert.ok(w.jobs.project_check.needs.includes('dispatch'));assert.match(w.jobs.project_check.if,/needs.dispatch.outputs.run == 'true'/);
 assert.ok(w.jobs['docs-build'].needs.includes('dispatch'));assert.ok(w.jobs['ci-gate'].needs.includes('dispatch'));
 assert.match(w.jobs['ci-gate'].steps.find(s=>s.run).run,/skipped/);assert.match(w.jobs.release.if,/needs.dispatch.outputs.run == 'true'/);assert.match(w.jobs['pages-deploy'].if,/needs.dispatch.outputs.run == 'true'/);
 assert.throws(()=>compile({...config,changes:{ignore:['**']}}),/ignore/i);
});
test('rename without old path falls back to full validation',()=>{
 assert.equal(selectValidation([{filename:'README.md',status:'renamed'}],['README.md']),true);
 for(const file of ['gha.config.json','gha.config.yaml','gha.config.yml'])assert.throws(()=>compile({...config,changes:{ignore:[file]}}),/ignore/i);
});
test('pushes validate only stable and release branches by default, so a pull request branch is validated once',()=>{
 const base={schemaVersion:1,profile:'generic',options:{commands:['make ci']},branches:{stable:['main']}};
 assert.deepEqual(compile(base).workflow.on.push,{branches:['main']});
 const released=compile({...base,release:{provider:'semantic-release',branches:['main','beta']}}).workflow.on;
 assert.deepEqual(released.push,{branches:['main','beta']});assert.deepEqual(released.pull_request,{});
 assert.deepEqual(compile({...base,branches:{...base.branches,push:['**']}}).workflow.on.push,{branches:['**']});
});
