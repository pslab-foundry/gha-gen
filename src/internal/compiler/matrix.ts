import type { ExecutionPlan, LogicalTask, PlannedJob } from '../../api/task.js';
import type { Job } from '../../api/workflow.js';
import { validId } from '../model/validation.js';
import { resolveRunner } from './catalog.js';
const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const placeholder = (key: string): string => `\${{ matrix.${key} }}`;
/** Values a job may vary across cells: its task id, runner label and runtime variant. */
const cellOf = (task: LogicalTask): Record<string, string> => ({ task: task.id, os: task.runner, ...task.variant });
/**
 * Replace whole-token occurrences of the cell's values with matrix placeholders. Instantiating the result with the
 * same values gives back the job exactly, so jobs with equal templates are equivalent cells of one matrix job.
 */
function template(job: Job, cell: Readonly<Record<string, string>>): string {
    const byValue = new Map<string, string>();
    for (const [key, value] of Object.entries(cell))
        if (value && !byValue.has(value))
            byValue.set(value, key);
    const values = [...byValue.keys()].sort((a, b) => b.length - a.length).map(escape);
    // Tokens: not inside identifiers or longer versions (`3.1` is not part of `3.12`, `26` not of `26.04`).
    const token = new RegExp(`(?<![A-Za-z0-9.])(?:${values.join('|')})(?![A-Za-z0-9]|\\.\\d)`, 'g');
    return JSON.stringify(job).replace(token, value => placeholder(byValue.get(value)!));
}
/** Job fields evaluated before matrix expansion, or never as expressions. */
function foldable(job: Job): boolean {
    const fixed = [job.if, job.needs, job.permissions, job.concurrency, ...job.steps.flatMap(s => [s.id, s.uses])];
    return !JSON.stringify(fixed).includes('${{ matrix.');
}
/**
 * Fold single-task jobs whose templates are equal into one job with `strategy.matrix.include`, one cell per task.
 * Values equal in every cell stay literal. Other jobs, and jobs needed by name, keep their own ids.
 */
export function foldMatrices(plan: ExecutionPlan, jobs: Readonly<Record<string, Job>>, failFast: boolean): { plan: ExecutionPlan; jobs: Record<string, Job> } {
    const candidates = new Map<string, PlannedJob[]>();
    for (const planned of plan.jobs) {
        if (planned.tasks.length !== 1 || !jobs[planned.id])
            continue;
        const text = template(jobs[planned.id]!, cellOf(planned.tasks[0]!));
        if (foldable(JSON.parse(text) as Job))
            candidates.set(text, [...candidates.get(text) ?? [], planned]);
    }
    const renamed = new Map<string, string>();
    const result: Record<string, Job> = {};
    const taken = new Set(Object.keys(jobs));
    const folded = new Map<string, { id: string; job: Job }>();
    for (const [text, group] of candidates) {
        if (group.length < 2)
            continue;
        const cells = group.map(p => cellOf(p.tasks[0]!));
        const varying = Object.keys(cells[0]!).filter(key => cells.some(c => c[key] !== cells[0]![key]));
        // Constant values return to their literal form.
        const literal = text.replace(/\$\{\{ matrix\.([\w-]+) \}\}/g, (match, key: string) => varying.includes(key) ? match : JSON.stringify(cells[0]![key]).slice(1, -1));
        const job = JSON.parse(literal) as Job;
        const parts = group.map(p => p.id.split('_'));
        const common = parts[0]!.filter((p, i) => parts.every(q => q[i] === p) && parts[0]!.slice(0, i).every((x, k) => parts.every(q => q[k] === x)));
        // Ids continue with runner and variant tokens (e.g. `ubuntu-latest_3_12`), whose shared prefix would mislead.
        const runners = new Set(group.map(p => p.tasks[0]!.runner.replace(/[^A-Za-z0-9_-]/g, '_')));
        const cut = common.findIndex(token => runners.has(token));
        let id = (cut < 0 ? common : common.slice(0, cut)).join('_');
        if (!validId(id) || taken.has(id))
            id = `${group[0]!.id}_matrix`;
        taken.add(id);
        const include = cells.map(c => Object.fromEntries([...varying.map(k => [k, c[k]!]), ...(varying.includes('os') ? [['image', resolveRunner(c.os!)]] : [])]));
        const matrix: Job = { ...job, ...(varying.includes('os') ? { 'runs-on': placeholder('image') } : {}), strategy: { 'fail-fast': failFast, matrix: { include } } };
        for (const p of group)
            renamed.set(p.id, id);
        folded.set(group[0]!.id, { id, job: matrix });
    }
    const rename = (needs: readonly string[] | undefined) => needs && [...new Set(needs.map(n => renamed.get(n) ?? n))];
    for (const [key, job] of Object.entries(jobs)) {
        const replacement = folded.get(key);
        if (replacement)
            result[replacement.id] = { ...replacement.job, ...(job.needs ? { needs: rename(job.needs) } : {}) };
        else if (!renamed.has(key))
            result[key] = job.needs ? { ...job, needs: rename(job.needs) } : job;
    }
    const groups = new Map<string, PlannedJob>();
    for (const planned of plan.jobs) {
        const id = renamed.get(planned.id) ?? planned.id;
        const existing = groups.get(id);
        groups.set(id, { id, tasks: [...existing?.tasks ?? [], ...planned.tasks], needs: rename(existing ? [...existing.needs, ...planned.needs] : planned.needs) ?? [] });
    }
    return { plan: { strategy: 'matrix', jobs: [...groups.values()] }, jobs: result };
}
