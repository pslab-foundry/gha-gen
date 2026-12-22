import type { ExecutionPlan, LogicalTask, PlannedJob } from '../../api/task.js';
import type { Job } from '../../api/workflow.js';
import { jobIds } from '../model/naming.js';
import { resolveRunner } from './catalog.js';
import { namingFor, platformLabel } from './naming.js';
import type { Naming } from './naming.js';
const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const placeholder = (key: string): string => `\${{ matrix.${key} }}`;
/** Values a job may vary across cells: platform (display name and runner label), runtime variant and task id. */
const cellOf = (task: LogicalTask, naming: Naming): Record<string, string> => ({ platform: platformLabel(task.runner, naming), os: task.runner, ...task.variant?.matrix, task: task.id });
/**
 * Replace whole-token occurrences of the cell's values with matrix placeholders. Instantiating the result with the
 * same values gives back the job exactly, so jobs with equal templates are equivalent cells of one matrix job.
 */
function template(job: Job, cell: Readonly<Record<string, string>>): string {
    const byValue = new Map<string, string>();
    for (const [key, value] of Object.entries(cell))
        if (value && !byValue.has(value))
            byValue.set(value, key); // eslint-disable-line sonarjs/arguments-order -- a map from values back to their keys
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
 * Values equal in every cell stay literal. Jobs are then renamed by the shortest ids that tell them apart;
 * `fixed` ids (manual groups) are kept.
 */
export function foldMatrices(plan: ExecutionPlan, jobs: Readonly<Record<string, Job>>, failFast: boolean, fixed: ReadonlySet<string> = new Set()): { plan: ExecutionPlan; jobs: Record<string, Job> } {
    const naming = namingFor(plan.jobs.flatMap(j => j.tasks));
    const candidates = new Map<string, PlannedJob[]>();
    for (const planned of plan.jobs) {
        if (planned.tasks.length !== 1 || !jobs[planned.id])
            continue;
        const text = template(jobs[planned.id]!, cellOf(planned.tasks[0]!, naming));
        if (foldable(JSON.parse(text) as Job))
            candidates.set(text, [...candidates.get(text) ?? [], planned]);
    }
    const folded = new Map<string, Job>();
    const members = new Map<string, PlannedJob[]>(plan.jobs.map(p => [p.id, [p]]));
    for (const [text, group] of candidates) {
        if (group.length < 2)
            continue;
        const cells = group.map(p => cellOf(p.tasks[0]!, naming));
        const varying = Object.keys(cells[0]!).filter(key => cells.some(c => c[key] !== cells[0]![key]));
        // Constant values return to their literal form.
        const literal = text.replace(/\$\{\{ matrix\.([\w-]+) \}\}/g, (match, key: string) => varying.includes(key) ? match : JSON.stringify(cells[0]![key]).slice(1, -1));
        const job = JSON.parse(literal) as Job;
        const runner = varying.includes('os') ? placeholder('image') : job['runs-on'];
        // The runner label only matters where the job uses it besides `runs-on`, which takes the resolved image.
        const keys = varying.flatMap(k => k !== 'os' ? [k] : JSON.stringify({ ...job, 'runs-on': runner }).includes(placeholder('os')) ? ['image', 'os'] : ['image']);
        const include = cells.map(c => Object.fromEntries(keys.map(k => [k, k === 'image' ? resolveRunner(c['os']!) : c[k]!])));
        folded.set(group[0]!.id, { ...job, 'runs-on': runner, strategy: { 'fail-fast': failFast, matrix: { include } } });
        members.set(group[0]!.id, group);
        for (const p of group.slice(1))
            members.delete(p.id);
    }
    const heads = [...members.keys()];
    const ids = jobIds(heads.map(h => members.get(h)!.flatMap(p => p.tasks)), heads.map(h => fixed.has(h) ? h : undefined));
    const renamed = new Map<string, string>();
    heads.forEach((head, i) => { for (const p of members.get(head)!) renamed.set(p.id, ids[i]!); });
    const rename = (needs: readonly string[]) => [...new Set(needs.map(n => renamed.get(n) ?? n))];
    const result: Record<string, Job> = {};
    for (const [i, head] of heads.entries()) {
        const job = folded.get(head) ?? jobs[head]!;
        result[ids[i]!] = job.needs ? { ...job, needs: rename(job.needs) } : job;
    }
    const planned = heads.map((head, i) => { const group = members.get(head)!; return { id: ids[i]!, tasks: group.flatMap(p => p.tasks), needs: rename(group.flatMap(p => p.needs)) }; });
    return { plan: { strategy: 'matrix', jobs: planned }, jobs: result };
}
