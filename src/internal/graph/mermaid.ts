import type { Compilation } from '../compiler/compile.js';
import type { CallJob, Job, Step } from '../../api/workflow.js';
import { isCallJob } from '../../api/workflow.js';
import { jobName, jobParts, namingFor } from '../compiler/naming.js';
import { pinnedVersions } from '../compiler/catalog.js';
import { emitYaml } from '../model/yaml.js';

import { levels, presets } from './levels.js';
import type { Level } from './levels.js';
export { levels, presets };
export type { Level };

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

/** Stages in pipeline order, with their icon and colour. */
const stageStyle: Readonly<Record<string, readonly [icon: string, colour: string, tint: string]>> = {
    Dispatch: ['🔀', '#64748b', '#e2e8f0'],
    Build: ['🔨', '#2563eb', '#dbeafe'],
    Test: ['🧪', '#16a34a', '#dcfce7'],
    Docs: ['📚', '#7c3aed', '#ede9fe'],
    Gate: ['🚦', '#d97706', '#fef3c7'],
    Release: ['🏷️', '#e11d48', '#ffe4e6'],
    Publish: ['📦', '#0d9488', '#ccfbf1'],
    Other: ['⚙️', '#6b7280', '#f3f4f6'],
};
const stageOrder = Object.keys(stageStyle);
const fixedStages: Readonly<Record<string, string>> = { dispatch: 'Dispatch', docs: 'Docs', pages: 'Docs', gate: 'Gate', release: 'Release', 'release-dry-run': 'Release', 'release-summary': 'Publish' };
const classDefs = [
    ...Object.entries(stageStyle).flatMap(([stage, [, colour, tint]]) => [
        `  classDef stage_${stage} fill:${tint},stroke:${colour},stroke-width:1.5px,color:#0f172a`,
        `  classDef box_${stage} fill:${colour}12,stroke:${colour},stroke-width:1.5px,color:${colour}`,
    ]),
    '  classDef workflow fill:#94a3b80d,stroke:#94a3b8,stroke-width:1px,stroke-dasharray:5 4,color:#64748b',
    '  classDef step fill:#ffffff,stroke:#cbd5e1,stroke-width:1px,color:#0f172a',
];
const slug = (s: string): string => s.replace(/\.ya?ml$/, '').replace(/[^A-Za-z0-9]/g, '_');
const escape = (s: string): string => s.replaceAll('"', '#quot;').replaceAll('<', '#lt;').replaceAll('>', '#gt;');
const text = (lines: readonly string[]): string => `"${lines.map(escape).join('<br>')}"`;
const short = (v: unknown): string => { const line = String(v).split('\n')[0]!; return line.length > 60 ? line.slice(0, 59) + '…' : line; };
const count = (n: number, noun: string): string => `▸ ${n} ${noun}${n === 1 ? '' : 's'}`;
/** `owner/repo@v1.2.3` for catalog pins, else the ref as written. */
const action = (uses: string): string => { const v = pinnedVersions.get(uses); return v ? `${uses.slice(0, uses.lastIndexOf('@'))}@${v}` : uses; };

interface JobNode {
    readonly id: string;
    readonly jobId: string;
    readonly file: string;
    /** The file's part of block ids. */
    readonly wf: string;
    readonly job: Job | CallJob;
    readonly stage: string;
    /** Label inside its stage, and on its own. */
    readonly inStage: readonly string[];
    readonly alone: string;
}
/** A drawable block: a workflow, a stage, a job or a step. Depth 0–3 in that order. */
interface Block {
    readonly id: string;
    readonly depth: number;
    readonly jobs: readonly JobNode[];
    readonly file?: string;
    readonly stage?: string;
    readonly step?: Step;
}
const hierarchy: readonly Level[] = ['workflows', 'stages', 'jobs', 'steps'];

/** Readable ids, told apart by a suffix where two names read the same once slugged (`tests-a`, `tests_a`). */
function distinct(): (key: string, id: string) => string {
    const owners = new Map<string, string>();
    return (key, id) => {
        let unique = id, n = 1;
        while (owners.has(unique) && owners.get(unique) !== key)
            unique = `${id}_${++n}`;
        owners.set(unique, key);
        return unique;
    };
}
function jobNodes(c: Compilation): JobNode[] {
    const naming = namingFor(c.tasks), fileId = distinct(), jobId_ = distinct();
    return Object.entries({ 'ci.yml': c.workflow, ...c.workflows }).flatMap(([file, workflow]) => Object.entries(workflow.jobs).map(([jobId, job]) => {
        const planned = file === 'ci.yml' ? c.plan.jobs.find(j => j.id === jobId) : undefined;
        const stage = planned ? jobParts(planned.tasks, naming).stage : file !== 'ci.yml' || isCallJob(job) ? 'Publish' : fixedStages[jobId] ?? 'Other';
        const own = jobId === 'gate' ? 'Gate' : job.name && !job.name.includes('${{') ? job.name : jobId;
        const parts = planned && jobParts(planned.tasks, naming);
        const inStage = parts ? (parts.parts.length ? parts.parts : [stage]).map((l, i, all) => i === all.length - 1 ? l + parts.note : l) : [own];
        const wf = fileId(file, slug(file));
        return { id: jobId_(`${file}/${jobId}`, `job_${wf}__${slug(jobId)}`), jobId, file, wf, job, stage: stageStyle[stage] ? stage : 'Other', inStage, alone: planned ? jobName(planned.tasks, naming) : own };
    }));
}
/** The workflow file a job calls, if it calls one. */
const called = (n: JobNode): string | undefined => isCallJob(n.job) ? n.job.uses.replace(/^\.\/\.github\/workflows\//, '') : undefined;
/** The jobs each job waits for: those it needs, and for the first jobs of a reusable workflow, the jobs calling it. */
function predecessors(nodes: readonly JobNode[]): Map<JobNode, JobNode[]> {
    return new Map(nodes.map(n => [n, n.job.needs?.length ? n.job.needs.map(need => nodes.find(m => m.file === n.file && m.jobId === need)!) : nodes.filter(m => called(m) === n.file)]));
}
/** Runners a job takes at once: one per matrix cell, none for a call (its called jobs take them). */
const cells = (job: Job | CallJob): number => isCallJob(job) ? 0 : job.strategy?.matrix.include.length ?? 1;
/**
 * The wave of each job a CI run reaches: 1 for jobs that need none, else one more than the last wave they wait for.
 * The first jobs of a reusable workflow wait for its call; jobs needing a call wait for the jobs it calls to end.
 * Jobs of the same wave can run at the same time. Workflows nothing calls start on events of their own and have none.
 */
function waves(nodes: readonly JobNode[]): Map<JobNode, number> {
    const preceding = predecessors(nodes), wave = new Map<JobNode, number>();
    const all = (w: (number | undefined)[]): number | undefined => w.length && w.every(x => x !== undefined) ? Math.max(...w) : undefined;
    /** The wave after which jobs needing `m` may start. */
    const done = (m: JobNode): number | undefined => {
        const file = called(m);
        return (file === undefined ? undefined : all(nodes.filter(x => x.file === file).map(of))) ?? of(m);
    };
    const of = (n: JobNode): number | undefined => {
        if (!wave.has(n)) {
            const before = preceding.get(n)!.map(n.job.needs?.length ? done : of);
            const own = before.length ? all(before) : n.file === 'ci.yml' ? 0 : undefined;
            if (own !== undefined)
                wave.set(n, own + 1);
        }
        return wave.get(n);
    };
    nodes.forEach(of);
    return wave;
}
/**
 * How parallel a CI run is: jobs, runners (matrix cells count apart), waves on the longest chain, and runners in the
 * widest wave. Jobs taking unequal times overlap across waves, so that is no bound on the runners busy at once.
 */
export function parallelism(c: Compilation): { jobs: number; runners: number; waves: number; widest: number } {
    const wave = waves(jobNodes(c)), load = new Map<number, number>();
    for (const [n, w] of wave)
        load.set(w, (load.get(w) ?? 0) + cells(n.job));
    return { jobs: wave.size, runners: [...load.values()].reduce((a, b) => a + b, 0), waves: Math.max(0, ...load.keys()), widest: Math.max(0, ...load.values()) };
}

/**
 * Mermaid flowchart of a compilation, akin to the graph GitHub draws for a run. `shown` sets the levels of detail;
 * each id in `toggled` opens a closed block by one level, or closes an open one. `details` maps every drawn block to
 * the YAML it stands for; `expandable` lists the blocks that `toggled` can open or close. Job cards tell their wave, and
 * matrix jobs are stacked cards: jobs of a wave run in parallel, and so do the cells of a matrix.
 */
export function mermaid(c: Compilation, shown: ReadonlySet<Level>, toggled: ReadonlySet<string> = new Set()): { text: string; details: Record<string, string>; expandable: string[] } {
    const files = Object.entries({ 'ci.yml': c.workflow, ...c.workflows });
    const nodes = jobNodes(c), wave = waves(nodes);
    const byStage = (a: JobNode, b: JobNode): number => stageOrder.indexOf(a.stage) - stageOrder.indexOf(b.stage);
    const groups = <K>(jobs: readonly JobNode[], key: (n: JobNode) => K): [K, JobNode[]][] => {
        const map = new Map<K, JobNode[]>();
        for (const n of jobs)
            map.set(key(n), [...map.get(key(n)) ?? [], n]);
        return [...map];
    };
    /** The blocks at `depth` within `parent`; workflows scope the stages inside them. */
    const blocksAt = (depth: number, parent: Block | undefined, jobs: readonly JobNode[]): Block[] => {
        switch (hierarchy[depth]) {
            case 'workflows': return groups(jobs, n => n.file).map(([file, members]) => ({ id: `wf_${members[0]!.wf}`, depth, jobs: members, file }));
            case 'stages': return groups([...jobs].sort(byStage), n => n.stage).map(([stage, members]) => ({ id: parent?.file ? `wf_${parent.jobs[0]!.wf}__${stage}` : `stage_${stage}`, depth, jobs: members, stage, ...(parent?.file ? { file: parent.file } : {}) }));
            case 'jobs': return jobs.map(n => ({ id: n.id, depth, jobs: [n], stage: n.stage, file: n.file }));
            default: return isCallJob(jobs[0]!.job) ? [] : jobs[0]!.job.steps.map((step, k) => ({ id: `${jobs[0]!.id}__s${k}`, depth, jobs, stage: jobs[0]!.stage, step }));
        }
    };
    const deepest = Math.max(...hierarchy.map((l, i) => shown.has(l) ? i : -1), 0);
    /** The next level shown below `depth`, if any. */
    const nextShown = (depth: number): number => hierarchy.findIndex((l, i) => i > depth && shown.has(l));
    /** Open by default: down to the next level shown; opened by a toggle: one level down. */
    const children = (b: Block): Block[] => blocksAt(!toggled.has(b.id) && nextShown(b.depth) >= 0 ? nextShown(b.depth) : b.depth + 1, b, b.jobs);
    const openable = (b: Block): boolean => b.step ? Boolean(b.step.uses || b.step.run) : b.depth < 3 && blocksAt(b.depth + 1, b, b.jobs).length > 0;
    const isOpen = (b: Block): boolean => openable(b) && (b.step ? shown.has('actions') : b.depth < deepest) !== toggled.has(b.id);
    const out = ['flowchart LR'], shapes: string[] = [], details: Record<string, string> = {}, expandable: string[] = [], classes = new Map<string, string[]>();
    /** The visible block standing for each job: the job itself, or the closed block that holds it. */
    const shownAs = new Map<string, string>();
    const style = (cls: string, id: string): void => { classes.set(cls, [...classes.get(cls) ?? [], id]); };
    const label = (b: Block, open: boolean, parent: Block | undefined): string[] => {
        const head = b.step
            ? [`${b.step.uses ? '🧩' : '▶️'} ${b.step.name ?? (b.step.uses ? action(b.step.uses) : short(b.step.run ?? 'step'))}`]
            : b.depth === 0
                ? [`📄 ${b.file!} · ${files.find(([f]) => f === b.file)![1].name}`]
                : b.depth === 1
                    ? [`${stageStyle[b.stage!]![0]} ${b.stage!}`]
                    : (() => { const n = b.jobs[0]!, lines = parent?.depth === 1 ? n.inStage : [n.alone]; return [`${isCallJob(n.job) ? '🔗' : '⚙️'} ${lines[0]!}`, ...lines.slice(1)]; })();
        if (b.step)
            return open ? [...head, ...b.step.uses ? [action(b.step.uses), ...Object.entries(b.step.with ?? {}).map(([k, v]) => `${k}: ${short(v)}`)] : (b.step.run ?? '').split('\n').filter(Boolean).slice(0, 4).map(short)] : head;
        if (open)
            return head;
        const job = b.depth === 2 ? b.jobs[0]!.job : undefined;
        const uses = job && !isCallJob(job) && shown.has('actions') ? [...new Set(job.steps.flatMap(s => s.uses ? [action(s.uses)] : []))] : [];
        const n = b.depth === 2 ? b.jobs[0]! : undefined, w = n && wave.get(n), k = n ? cells(n.job) : 1;
        const timing = [...w ? [`⏱ wave ${w}`] : [], ...k > 1 ? [`×${k} in parallel`] : []].join(' · ');
        const inside = !openable(b) ? [] : job ? (isCallJob(job) ? [] : [count(job.steps.length, 'step')]) : [count(b.jobs.length, 'job')];
        return [...head, ...timing ? [timing] : [], ...uses, ...inside];
    };
    const draw = (b: Block, parent: Block | undefined, indent: string): void => {
        const open = isOpen(b);
        if (openable(b))
            expandable.push(b.id);
        if (!b.step)
            for (const n of b.jobs)
                shownAs.set(n.id, b.id);
        details[b.id] = b.step ? emitYaml(b.step) : b.depth === 2 ? emitYaml(b.jobs[0]!.job) : emitYaml(Object.fromEntries(b.jobs.map(n => [n.jobId, n.job])));
        const lines = label(b, open, parent);
        if (open && !b.step) {
            out.push(`${indent}subgraph ${b.id}[${text(lines)}]`);
            const inner = children(b);
            if (b.depth === 2)
                out.push(`${indent}  direction TB`);
            for (const child of inner)
                draw(child, b, indent + '  ');
            if (b.depth === 2)
                for (let k = 1; k < inner.length; k++)
                    out.push(`${indent}  ${inner[k - 1]!.id} --> ${inner[k]!.id}`);
            out.push(`${indent}end`);
            style(b.depth === 0 ? 'workflow' : `box_${b.stage!}`, b.id);
            return;
        }
        const shape = b.step ? ['[', ']'] : b.depth === 0 ? ['[[', ']]'] : b.depth === 1 ? ['([', '])'] : ['(', ')'];
        out.push(`${indent}${b.id}${shape[0]}${text(lines)}${shape[1]}`);
        style(b.step ? 'step' : b.depth === 0 ? 'workflow' : `stage_${b.stage!}`, b.id);
        if (b.depth === 2 && cells(b.jobs[0]!.job) > 1)
            shapes.push(`  ${b.id}@{ shape: procs }`);
    };
    const first = hierarchy.findIndex(l => shown.has(l));
    for (const b of blocksAt(first < 0 ? 0 : first, undefined, nodes))
        draw(b, undefined, '  ');
    const edges = new Set<string>();
    const link = (from: JobNode, to: JobNode): void => {
        const [a, b] = [shownAs.get(from.id)!, shownAs.get(to.id)!];
        if (a !== b)
            edges.add(`  ${a} --> ${b}`);
    };
    for (const [n, before] of predecessors(nodes))
        for (const p of before)
            link(p, n);
    const used = classDefs.filter(d => classes.has(d.split(' ')[3]!));
    return { text: [...out, ...edges, ...shapes, ...used, ...[...classes].map(([cls, ids]) => `  class ${ids.join(',')} ${cls}`)].join('\n') + '\n', details, expandable };
}
