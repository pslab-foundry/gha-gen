import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const cli=fileURLToPath(new URL('../dist/cli.js',import.meta.url));
const run=(root,...args)=>spawnSync(process.execPath,[cli,...args,'--root',root],{encoding:'utf8'});
test('CLI initializes, previews, generates, checks and detects drift',t=>{
 const root=mkdtempSync(join(tmpdir(),'gha-cli-'));t.after(()=>rmSync(root,{recursive:true,force:true}));writeFileSync(join(root,'pyproject.toml'),'[project]\nname="test"\n');writeFileSync(join(root,'uv.lock'),'');
 assert.equal(run(root,'inspect').status,0);assert.match(run(root,'inspect').stdout,/python-uv/);
 assert.equal(run(root,'init').status,0);const config=JSON.parse(readFileSync(join(root,'gha.config.json'),'utf8'));assert.equal(config.profile,'python-uv');
 assert.equal(run(root,'check').status,1);assert.match(run(root,'diff').stdout,/create/);
 assert.equal(run(root,'generate').status,0);assert.equal(run(root,'check').status,0);
 assert.equal(run(root,'validate').status,0);assert.match(run(root,'graph').stdout,/digraph/);assert.match(run(root,'explain').stdout,/logical tasks/);
 config.name='Different';writeFileSync(join(root,'gha.config.json'),JSON.stringify(config));assert.equal(run(root,'check').status,1);assert.equal(run(root,'generate').status,0);assert.equal(run(root,'check').status,0);
});
