import type { Job } from '../../api/workflow.js';
import { expression } from '../../api/workflow.js';
import { keys, object, strings } from './input.js';
import { shQuote } from './lowering.js';
/** Return true unless a complete nonempty file list is positively classified as ignored. */
export function selectValidation(files: unknown, ignore: readonly string[]): boolean {
    if (!Array.isArray(files) || files.length === 0 || files.length >= 300)
        return true;
    function ignored(p: unknown): boolean {
        return typeof p === 'string' && ignore.some(pattern => pattern.endsWith('/**') ? p.startsWith(pattern.slice(0, -2)) : p === pattern);
    }
    return files.some(f => typeof f !== 'object' || f === null || !ignored(f.filename) || (f.status === 'renamed' && typeof f.previous_filename !== 'string') || (f.previous_filename !== undefined && !ignored(f.previous_filename)));
}
const gateScript = `const jobs=JSON.parse(process.env.NEEDS); const dispatcher=jobs.dispatch; delete jobs.dispatch;
const run=dispatcher?.outputs?.run; if(dispatcher?.result!=="success" || !["true","false"].includes(run)) process.exit(1);
const expected=run==="true"?"success":"skipped";
for(const [id,job] of Object.entries(jobs)) console.log(id,job.result);
if(!Object.keys(jobs).length || Object.values(jobs).some(job=>job.result!==expected)) process.exit(1);`;
export const ordinaryGateScript = `const jobs=Object.entries(JSON.parse(process.env.NEEDS)); for (const [id,j] of jobs) console.log(id,j.result); if (!jobs.length || jobs.some(([,j])=>j.result!=="success")) process.exit(1)`;
export function dispatcher(raw: unknown): Job | undefined {
    if (raw === undefined)
        return;
    const c = object(raw, 'changes');
    keys(c, ['ignore'], 'changes');
    const ignore = strings(c.ignore, 'ignore patterns').map(p => {
        const plain = p.endsWith('/**') ? p.slice(0, -3) : p;
        if (!/^[A-Za-z0-9_.-][A-Za-z0-9_./-]*$/.test(plain) || plain === '.' || plain.split('/').includes('..') || plain.startsWith('.github/') || plain === '.github' || /^gha\.config\.(json|ya?ml)$/.test(plain))
            throw new Error(`Invalid ignore pattern: ${p}`);
        return p;
    });
    const classify = `const fs=require('node:fs'); const selectValidation=${selectValidation.toString()}; let run=true; try { const data=JSON.parse(fs.readFileSync(process.argv[1],'utf8')); if(data.status==='ahead'||data.status==='identical') run=selectValidation(data.files,JSON.parse(process.env.IGNORE)); } catch {} console.log(run?'true':'false');`;
    const script = `run=true
if [[ "$GITHUB_EVENT_NAME" == push && "$BEFORE" =~ ^[0-9a-f]{40}$ && "$BEFORE" != 0000000000000000000000000000000000000000 ]]; then
  file="$RUNNER_TEMP/gha-gen-compare.json"
  if gh api "repos/$GITHUB_REPOSITORY/compare/$BEFORE...$GITHUB_SHA" > "$file"; then
    run=$(node -e ${shQuote(classify)} "$file") || run=true
  fi
fi
printf 'run=%s\\n' "$run" >> "$GITHUB_OUTPUT"`;
    return { name: 'Select validation', 'runs-on': 'ubuntu-latest', permissions: { contents: 'read' }, outputs: { run: expression('steps.changes.outputs.run') }, steps: [{ name: 'Detect ignored-only push', id: 'changes', shell: 'bash', env: { GH_TOKEN: expression('github.token'), BEFORE: expression('github.event.before'), IGNORE: JSON.stringify(ignore) }, run: script }] };
}
export function requireValidation(job: Job): Job {
    const condition = job.if?.startsWith('${{ ') ? job.if.slice(4, -3).trim() : job.if;
    return { ...job, needs: [...new Set(['dispatch', ...(job.needs ?? [])])], if: expression(`needs.dispatch.outputs.run == 'true'${condition ? ` && (${condition})` : ''}`) };
}
export const gateCommand = (withDispatcher: boolean): string => `node -e ${shQuote(withDispatcher ? gateScript : ordinaryGateScript)}`;
