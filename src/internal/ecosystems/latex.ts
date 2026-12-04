import type { EcosystemModule } from '../../api/configuration.js';
import type { Operation } from '../../api/task.js';
import { choice, env, id, keys, object, path, runnerList, setup, string, strings, token } from '../compiler/input.js';
import { artifacts, command, task } from './common.js';
export const latexModule:EcosystemModule={
    profiles:['latex-paper','latex-proposal','latex-presentation'],
    contribute(c){
        const o=c.options; keys(o,['backend','runner','command','documents','apt','preprocess','artifacts','setup'],'LaTeX options');
        const backend=choice(o.backend,'LaTeX backend',['make','latexmk','danysk'] as const,c.profile==='latex-proposal'?'make':'latexmk');
        const runner=runnerList([string(o.runner,'LaTeX runner','ubuntu-latest')],'LaTeX runner',[])[0]!;
        if(!runner.startsWith('ubuntu'))throw new Error('Built-in LaTeX backends require an Ubuntu runner');
        const install=backend==='danysk'?[]:[{name:'Install TeX dependencies',shell:'bash',run:'sudo apt-get update && sudo apt-get install -y --no-install-recommends '+strings(o.apt,'apt packages',['latexmk','texlive-latex-base','texlive-latex-recommended','texlive-latex-extra','texlive-fonts-recommended','make']).map(s=>token(s,'apt package')).join(' ')}];
        const setupSteps=[...install,...setup(o.setup,'LaTeX setup'),...strings(o.preprocess,'preprocess',[],true).map(run=>({run,shell:'bash','working-directory':c.path}))];
        if(backend==='danysk'){
            if(c.path!=='.')throw new Error('DanySK LaTeX discovery scans repository root; use another backend in subdirectories');
            if(o.documents!==undefined||o.command!==undefined||o.apt!==undefined)throw new Error('DanySK LaTeX backend uses automatic discovery, not explicit documents or apt');
            return [task(c,'compile',runner,'latex',[{kind:'steps',steps:[{name:'Compile LaTeX documents',uses:c.action('latex')}]},...artifacts(c,o.artifacts??[{name:`${c.id}_pdfs`,paths:['**/*.pdf']}])],{setup:setupSteps,setupKey:`latex:${c.path}:${backend}`})];
        }
        if(backend==='make'){
            if(o.documents!==undefined)throw new Error('Make backend delegates document selection to the command');
            return [task(c,'compile',runner,'latex',[command(c,string(o.command,'LaTeX command','make ci')),...artifacts(c,o.artifacts??[{name:`${c.id}_pdfs`,paths:['build/**/*.pdf']}])],{setup:setupSteps,setupKey:`latex:${c.path}:${backend}`})];
        }
        if(o.command!==undefined)throw new Error('Use make or generic profile for custom commands');
        const docs=o.documents??[{id:'main',root:'main.tex'}]; if(!Array.isArray(docs)||!docs.length)throw new Error('documents: expected nonempty array');
        if(o.artifacts!==undefined)throw new Error('Explicit latexmk variants upload separate artifacts; use make for custom artifacts');
        return docs.map(raw=>{
            const d=object(raw,'document');keys(d,['id','root','env'],'document');const name=id(d.id,'document id');const root=path(d.root,'document root');if(!root.endsWith('.tex')||root.startsWith('-'))throw new Error('document root must be a .tex path');
            const ops:Operation[]=[command(c,`latexmk -pdf -file-line-error -halt-on-error -interaction=nonstopmode -outdir=build/${name} ${root}`,env(d.env,'document environment')),...artifacts(c,[{name:`${c.id}_${name}_pdfs`,paths:[`build/${name}/*.pdf`]}])];
            return task(c,`compile_${name}`,runner,'latex',ops,{setup:setupSteps,setupKey:`latex:${c.path}:${backend}`});
        });
    },
};
