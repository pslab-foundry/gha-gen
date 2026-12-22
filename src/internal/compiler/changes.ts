import type { Job } from '../../api/workflow.js';
import { expression } from '../../api/workflow.js';
import { keys, object, strings } from './input.js';
/** Return true unless a complete nonempty file list is positively classified as ignored. */
export function selectValidation(files: unknown, ignore: readonly string[]): boolean {
    if (!Array.isArray(files) || files.length === 0 || files.length >= 300)
        return true;
    function ignored(p: unknown): boolean {
        return typeof p === 'string' && ignore.some(pattern => pattern.endsWith('/**') ? p.startsWith(pattern.slice(0, -2)) : p === pattern);
    }
    return (files as unknown[]).some(entry => {
        if (typeof entry !== 'object' || entry === null)
            return true;
        const f = entry as { filename?: unknown; status?: unknown; previous_filename?: unknown };
        return !ignored(f.filename) || (f.status === 'renamed' && typeof f.previous_filename !== 'string') || (f.previous_filename !== undefined && !ignored(f.previous_filename));
    });
}
// Writes a Markdown digest to the job summary and the log: a heading with the outcome, then one grid per stage
// (rows: component and platform; columns: variant) from the downloaded task records, and the jobs without tasks.
// TASKS maps task ids to [job, stage, row, column]; JOBS maps job ids to names.
const digest = `const digest=jobs=>{const fs=require("node:fs"); const out=[]; const grid=JSON.parse(process.env.TASKS), names=JSON.parse(process.env.JOBS);
const results={}; try { for (const f of fs.readdirSync(process.env.REPORTS)) if (f.endsWith(".json")) { const r=JSON.parse(fs.readFileSync(process.env.REPORTS+"/"+f,"utf8")); results[r.task]=r.result; } } catch {}
const count=(x,tag)=>x.split("<"+tag).length-1;
const tests=task=>{ const dir=process.env.REPORTS+"/"+task+".junit"; if (!fs.existsSync(dir)) return ""; let t=0,f=0,s=0; for (const n of fs.readdirSync(dir)) { const x=fs.readFileSync(dir+"/"+n,"utf8"); t+=count(x,"testcase"); f+=count(x,"failure")+count(x,"error"); s+=count(x,"skipped"); } return " "+(t-f-s)+"/"+(t-s); };
const icons={success:"✅",failure:"❌","expected-failure":"⚠️ expected failure","unexpected-pass":"⚠️ unexpected pass",skipped:"⏭ skipped",cancelled:"🚫 cancelled"};
const show=r=>icons[r]??r??"–";
const failed=Object.values(jobs).filter(j=>!["success","skipped"].includes(j.result)).length;
out.push("## CI "+(failed?"❌ "+failed+" failed job"+(failed>1?"s":""):"✅"),"");
const stages={}; if (Object.keys(results).length) for (const [task,[job,stage,row,col]] of Object.entries(grid)) (stages[stage]??=[]).push({task,row,col});
for (const [stage,list] of Object.entries(stages)) {
  const cell=x=>x?show(results[x.task]??"not reported")+tests(x.task):"";
  const rows=[...new Set(list.map(x=>x.row))], cols=[...new Set(list.map(x=>x.col))];
  if (list.length===1 && !rows[0] && !cols[0]) { out.push("**"+stage+"** "+cell(list[0]),""); continue; }
  out.push("**"+stage+"**","","| "+[" ",...cols.map(c=>c||"Result")].join(" | ")+" |","|"+"---|".repeat(cols.length+1));
  for (const r of rows) out.push("| "+[r,...cols.map(c=>cell(list.find(x=>x.row===r&&x.col===c)))].join(" | ")+" |");
  out.push("");
}
const covered=new Set(Object.keys(stages).length?Object.values(grid).map(g=>g[0]):[]);
for (const [id,j] of Object.entries(jobs)) if (!covered.has(id)) out.push("**"+(names[id]??id)+"** "+show(j.result),"");
console.log(out.join("\\n")); fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,out.join("\\n")+"\\n");};`;
const gateScript = `${digest} const jobs=JSON.parse(process.env.NEEDS); const dispatcher=jobs.dispatch; delete jobs.dispatch; digest(jobs);
const run=dispatcher?.outputs?.run; if(dispatcher?.result!=="success" || !["true","false"].includes(run)) process.exit(1);
const expected=run==="true"?"success":"skipped";
if(!Object.keys(jobs).length || Object.values(jobs).some(job=>job.result!==expected)) process.exit(1);`;
export const ordinaryGateScript = `${digest} const jobs=JSON.parse(process.env.NEEDS); digest(jobs); const results=Object.values(jobs).map(j=>j.result); if (!results.length || results.some(r=>r!=="success")) process.exit(1)`;
export function dispatcher(raw: unknown): Job | undefined {
    if (raw === undefined)
        return;
    const c = object(raw, 'changes');
    keys(c, ['ignore'], 'changes');
    const ignore = strings(c['ignore'], 'ignore patterns').map(p => {
        const plain = p.endsWith('/**') ? p.slice(0, -3) : p;
        if (!/^[A-Za-z0-9_.-][A-Za-z0-9_./-]*$/.test(plain) || plain === '.' || plain.split('/').includes('..') || plain.startsWith('.github/') || plain === '.github' || /^gha\.config\.(json|ya?ml)$/.test(plain))
            throw new Error(`Invalid ignore pattern: ${p}`);
        return p;
    });
    const classify = `const fs=require('node:fs'); const selectValidation=${selectValidation.toString()}; let run=true; try { const data=JSON.parse(fs.readFileSync(process.env.COMPARE,'utf8')); if(data.status==='ahead'||data.status==='identical') run=selectValidation(data.files,JSON.parse(process.env.IGNORE)); } catch {} console.log(run?'true':'false');`;
    const script = `run=true
if [[ "$GITHUB_EVENT_NAME" == push && "$BEFORE" =~ ^[0-9a-f]{40}$ && "$BEFORE" != 0000000000000000000000000000000000000000 ]]; then
  file="$RUNNER_TEMP/gha-gen-compare.json"
  if gh api "repos/$GITHUB_REPOSITORY/compare/$BEFORE...$GITHUB_SHA" > "$file"; then
    run=$(COMPARE="$file" node - <<'JS'
${classify}
JS
) || run=true
  fi
fi
printf 'run=%s\\n' "$run" >> "$GITHUB_OUTPUT"`;
    return { name: 'Select', 'runs-on': 'ubuntu-latest', permissions: { contents: 'read' }, outputs: { run: expression('steps.changes.outputs.run') }, steps: [{ name: 'Detect ignored-only push', id: 'changes', shell: 'bash', env: { GH_TOKEN: expression('github.token'), BEFORE: expression('github.event.before'), IGNORE: JSON.stringify(ignore) }, run: script }] };
}
export function requireValidation(job: Job): Job {
    const condition = job.if?.startsWith('${{ ') ? job.if.slice(4, -3).trim() : job.if;
    return { ...job, needs: [...new Set(['dispatch', ...(job.needs ?? [])])], if: expression(`needs.dispatch.outputs.run == 'true'${condition ? ` && (${condition})` : ''}`) };
}
/** Node reads the script from a quoted heredoc, so it stays readable in the generated script file. */
// A team pull request's run defers to the run of its branch push, which validates the same commits.
const deferred = 'if (process.env.TEAM==="true") { const out="## CI ⏭ validated on push\\n\\nThis pull request comes from a branch of this repository: the branch push run validates it."; console.log(out); require("node:fs").appendFileSync(process.env.GITHUB_STEP_SUMMARY,out+"\\n"); process.exit(0); }';
export const gateCommand = (withDispatcher: boolean, deferrable = false): string => `node - <<'JS'\n${deferrable ? deferred + '\n' : ''}${withDispatcher ? gateScript : ordinaryGateScript}\nJS`;
/** True in a run started by a pull request from a branch of the repository itself (not a fork). */
export const teamPullRequest = "github.event_name == 'pull_request' && github.event.pull_request.head.repo.full_name == github.repository";
