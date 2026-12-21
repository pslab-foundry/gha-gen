import type { Compilation } from '../compiler/compile.js';
import type { CallJob, Job, Step } from '../../api/workflow.js';
import { isCallJob } from '../../api/workflow.js';
import { jobName, jobParts, namingFor } from '../compiler/naming.js';
import { pinnedVersions } from '../compiler/catalog.js';
import { emitYaml } from '../model/yaml.js';

/** What a graph can show: conceptual stages, the workflow files they map to, jobs, their steps, and the actions steps run. */
export const levels = ['stages', 'workflows', 'jobs', 'steps', 'actions'] as const;
export type Level = typeof levels[number];
/** `logical`: stages and the workflows they land in; `physical`: the jobs of the compiled workflows, by stage. */
export const presets: Readonly<Record<string, readonly Level[]>> = { logical: ['stages', 'workflows'], physical: ['workflows', 'stages', 'jobs'] };

/** `physical,+steps,-stages`: presets and level names add what they show, `-` drops it. Steps imply jobs. */
export function detailLevels(spec = 'physical'): Set<Level> {
    const shown = new Set<Level>();
    for (const item of spec.split(',').map(s => s.trim()).filter(Boolean)) {
        const name = item.replace(/^[+-]/, '');
        const named = Object.hasOwn(presets, name) ? presets[name]! : (levels as readonly string[]).includes(name) ? [name as Level] : undefined;
        if (!named)
            throw new Error(`Unknown graph detail ${name}; use ${[...Object.keys(presets), ...levels].join(', ')}, optionally prefixed with + or -`);
        for (const level of named)
            if (item.startsWith('-'))
                shown.delete(level);
            else
                shown.add(level);
    }
    if (shown.has('steps'))
        shown.add('jobs');
    return shown;
}

const stageOrder = ['Dispatch', 'Build', 'Test', 'Docs', 'Gate', 'Release', 'Publish'];
const fixedStages: Readonly<Record<string, string>> = { dispatch: 'Dispatch', docs: 'Docs', pages: 'Docs', gate: 'Gate', release: 'Release', 'release-summary': 'Publish' };
const slug = (s: string): string => s.replace(/\.ya?ml$/, '').replace(/[^A-Za-z0-9]/g, '_');
const escape = (s: string): string => s.replaceAll('"', '#quot;').replaceAll('<', '#lt;').replaceAll('>', '#gt;');
const label = (lines: readonly string[]): string => `["${lines.map(escape).join('<br>')}"]`;
const short = (v: unknown): string => { const line = String(v).split('\n')[0]!; return line.length > 60 ? line.slice(0, 59) + '…' : line; };
/** `owner/repo@v1.2.3` for catalog pins, else the ref as written. */
const action = (uses: string): string => { const v = pinnedVersions.get(uses); return v ? `${uses.slice(0, uses.lastIndexOf('@'))}@${v}` : uses; };
const stepLines = (s: Step, actions: boolean): string[] => [
    s.name ?? (s.uses ? action(s.uses) : short(s.run ?? 'step')),
    ...(actions && s.uses ? [action(s.uses), ...Object.entries(s.with ?? {}).map(([k, v]) => `${k}: ${short(v)}`)] : []),
];

interface Node {
    readonly id: string;
    readonly jobId: string;
    readonly file: string;
    readonly job: Job | CallJob;
    readonly stage: string;
    readonly lines: readonly string[];
}

/**
 * Mermaid flowchart of a compilation, akin to the graph GitHub draws for a run, at the given levels of detail.
 * `details` maps each drawn node id to the YAML it stands for, for interactive exploration.
 */
export function mermaid(c: Compilation, shown: ReadonlySet<Level>): { text: string; details: Record<string, string> } {
    const naming = namingFor(c.tasks);
    const files = Object.entries({ 'ci.yml': c.workflow, ...c.workflows });
    const nodes: Node[] = files.flatMap(([file, workflow]) => Object.entries(workflow.jobs).map(([jobId, job]) => {
        const planned = file === 'ci.yml' ? c.plan.jobs.find(j => j.id === jobId) : undefined;
        const parts = planned && jobParts(planned.tasks, naming);
        const stage = parts ? parts.stage : file !== 'ci.yml' || isCallJob(job) ? 'Publish' : fixedStages[jobId] ?? 'Other';
        const own = jobId === 'gate' ? 'Gate' : job.name && !job.name.includes('${{') ? job.name : jobId;
        const lines = planned ? (shown.has('stages') ? (parts!.parts.length ? [...parts!.parts] : [stage]).map((l, i, all) => i === all.length - 1 ? l + parts!.note : l) : [jobName(planned.tasks, naming)]) : [own];
        const uses = shown.has('actions') && !shown.has('steps') && !isCallJob(job) ? [...new Set(job.steps.flatMap(s => s.uses ? [action(s.uses)] : []))] : [];
        return { id: `job_${slug(file)}__${slug(jobId)}`, jobId, file, job, stage, lines: [...lines, ...uses] };
    }));
    const rank = (n: Node): number => (shown.has('workflows') ? files.findIndex(([f]) => f === n.file) * 100 : 0) + (shown.has('stages') ? stageOrder.indexOf(n.stage) : 0);
    nodes.sort((a, b) => rank(a) - rank(b));
    const outer = (n: Node): string => shown.has('workflows') ? `wf_${slug(n.file)}` : '';
    const inner = (n: Node): string => shown.has('stages') ? (outer(n) ? `${outer(n)}__${n.stage}` : `stage_${n.stage}`) : '';
    const unit = (n: Node): string => shown.has('jobs') ? n.id : inner(n) || outer(n) || 'all';
    const title = (file: string): string => `${file} · ${files.find(([f]) => f === file)![1].name}`;
    const out = ['flowchart LR'], details: Record<string, string> = {};
    const groups = new Map<string, Map<string, Node[]>>();
    for (const n of nodes) {
        const byStage = groups.get(outer(n)) ?? new Map<string, Node[]>();
        groups.set(outer(n), byStage.set(inner(n), [...byStage.get(inner(n)) ?? [], n]));
    }
    for (const [o, byStage] of groups) {
        const first = [...byStage.values()][0]![0]!;
        if (o && (shown.has('jobs') || shown.has('stages')))
            out.push(`  subgraph ${o}${label([title(first.file)])}`);
        for (const [i, members] of byStage) {
            const indent = '  '.repeat(1 + Number(Boolean(o)) + Number(Boolean(i)));
            if (!shown.has('jobs')) {
                const id = unit(members[0]!);
                out.push(`${indent.slice(2)}${id}${label([i ? members[0]!.stage : o ? title(first.file) : 'Workflows'])}`);
                details[id] = emitYaml(Object.fromEntries(members.map(n => [n.jobId, n.job])));
                continue;
            }
            if (i)
                out.push(`${indent.slice(2)}subgraph ${i}${label([members[0]!.stage])}`);
            for (const n of members) {
                details[n.id] = emitYaml(n.job);
                if (!shown.has('steps') || isCallJob(n.job) || !n.job.steps.length) {
                    out.push(`${indent}${n.id}${label(n.lines)}`);
                    continue;
                }
                out.push(`${indent}subgraph ${n.id}${label(n.lines)}`, `${indent}  direction TB`);
                n.job.steps.forEach((s, k) => {
                    details[`${n.id}__s${k}`] = emitYaml(s);
                    out.push(`${indent}  ${n.id}__s${k}${label(stepLines(s, shown.has('actions')))}`);
                });
                for (let k = 1; k < n.job.steps.length; k++)
                    out.push(`${indent}  ${n.id}__s${k - 1} --> ${n.id}__s${k}`);
                out.push(`${indent}end`);
            }
            if (i)
                out.push(`${indent.slice(2)}end`);
        }
        if (o && (shown.has('jobs') || shown.has('stages')))
            out.push('  end');
    }
    const edges = new Set<string>();
    const link = (from: Node, to: Node): void => { if (unit(from) !== unit(to)) edges.add(`  ${unit(from)} --> ${unit(to)}`); };
    for (const n of nodes) {
        for (const need of n.job.needs ?? [])
            link(nodes.find(m => m.file === n.file && m.jobId === need)!, n);
        // A reusable workflow starts with its jobs that need none.
        if (isCallJob(n.job)) {
            const called = n.job.uses.replace(/^\.\/\.github\/workflows\//, '');
            for (const entry of nodes.filter(m => m.file === called && !m.job.needs?.length))
                link(n, entry);
        }
    }
    return { text: [...out, ...edges].join('\n') + '\n', details };
}
