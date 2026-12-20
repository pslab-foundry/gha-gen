import type { LogicalTask, Variant } from '../../api/task.js';
import { stages } from '../../api/task.js';
import { resolveRunner } from './catalog.js';
// Display names follow stage · component · platform · variant (deviation), stating each dimension once and only when it varies.
const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
export const stageLabel = (task: LogicalTask): string => capital(task.stage ?? task.id);
export const stageRank = (task: LogicalTask): number => task.stage ? stages.indexOf(task.stage) : stages.length;
const osNames: Readonly<Record<string, string>> = { ubuntu: 'Ubuntu', windows: 'Windows', macos: 'macOS' };
/** `ubuntu-26.04` → Ubuntu 26.04 (x64); macOS images are arm64 except the large (Intel) ones. Unknown labels stay as they are. */
function platform(runner: string): { name: string; arch?: string; unusual?: boolean } {
    const [os = runner, ...rest] = resolveRunner(runner).split('-');
    if (!osNames[os])
        return { name: runner };
    const arm = rest.includes('arm') || (os === 'macos' && !rest.includes('large'));
    return { name: [osNames[os], ...rest.filter(t => t !== 'arm')].join(' '), arch: arm ? 'arm64' : 'x64', unusual: arm !== (os === 'macos') };
}
/** What a workflow must name to tell its tasks apart: architectures when one is not its OS's usual one, qualifiers of families that have several. */
export interface Naming {
    readonly arch: boolean;
    readonly qualified: ReadonlySet<string>;
    /** Stages whose tasks all belong to one component: their job names leave it out. */
    readonly soleComponent: ReadonlySet<string>;
}
export function namingFor(tasks: readonly LogicalTask[]): Naming {
    const qualifiers = new Map<string, Set<string>>();
    for (const t of tasks)
        if (t.variant?.qualifier)
            qualifiers.set(t.variant.family, (qualifiers.get(t.variant.family) ?? new Set()).add(t.variant.qualifier));
    const components = new Map<string, Set<string | undefined>>();
    for (const t of tasks)
        components.set(stageLabel(t), (components.get(stageLabel(t)) ?? new Set()).add(t.component));
    return { arch: tasks.some(t => t.platform && platform(t.runner).unusual), qualified: new Set([...qualifiers].filter(([, s]) => s.size > 1).map(([f]) => f)), soleComponent: new Set([...components].filter(([, s]) => s.size === 1).map(([stage]) => stage)) };
}
export function platformLabel(runner: string, n: Naming): string {
    const p = platform(runner);
    return n.arch && p.arch ? `${p.name} (${p.arch})` : p.name;
}
const version = (v: Variant, n: Naming): string => [v.version, n.qualified.has(v.family) && v.qualifier ? `(${capital(v.qualifier)})` : ''].filter(Boolean).join(' ');
export const variantLabel = (v: Variant, n: Naming): string => [v.family, version(v, n)].filter(Boolean).join(' ');
/** `3.12–3.14` for consecutive release lines, otherwise a list. */
function versions(list: readonly string[]): string {
    const parts = list.map(v => v.split('.').map(Number));
    const consecutive = list.length > 1 && parts.every((p, i) => p.every(Number.isInteger) && (i === 0 || (p.length === parts[i - 1]!.length && p.slice(0, -1).join('.') === parts[i - 1]!.slice(0, -1).join('.') && p.at(-1) === parts[i - 1]!.at(-1)! + 1)));
    return consecutive ? `${list[0]}–${list.at(-1)}` : list.join(', ');
}
const unique = <T>(values: readonly T[]): T[] => [...new Set(values)];
const notes = (t: LogicalTask): string[] => [t.note, t.expectedFailure ? 'expected to fail' : undefined].filter((x): x is string => Boolean(x));
/** The job's dimensions after its stage (component, platforms, variants) and the deviations all its tasks share. */
export function jobParts(tasks: readonly LogicalTask[], n: Naming): { stage: string; parts: string[]; note: string } {
    const families = new Map<string, string[]>();
    for (const t of tasks)
        if (t.variant)
            families.set(t.variant.family, unique([...families.get(t.variant.family) ?? [], version(t.variant, n)]));
    const variants = [...families].map(([family, vs]) => [family, versions(vs.filter(Boolean))].filter(Boolean).join(' ')).join(', ');
    const component = unique(tasks.map(t => t.component));
    const shared = notes(tasks[0]!).filter(x => tasks.every(t => notes(t).includes(x)));
    const sole = tasks.every(t => n.soleComponent.has(stageLabel(t)));
    const parts = [component.length === 1 && !sole ? component[0] : undefined, tasks.every(t => t.platform) ? unique(tasks.map(t => platformLabel(t.runner, n))).join(', ') : undefined, variants];
    return { stage: unique(tasks.map(stageLabel)).join(' & '), parts: parts.filter((p): p is string => Boolean(p)), note: shared.length ? ` (${shared.join(', ')})` : '' };
}
export function jobName(tasks: readonly LogicalTask[], n: Naming): string {
    const { stage, parts, note } = jobParts(tasks, n);
    return [stage, ...parts].join(' · ') + note;
}
/** Short prefix telling one task from the others in its job: the version when the family is shared, else the variant. */
export function taskPrefix(task: LogicalTask, tasks: readonly LogicalTask[], n: Naming): string {
    const sameFamily = task.variant && tasks.every(t => t.variant?.family === task.variant!.family);
    const label = task.variant ? (sameFamily && version(task.variant, n)) || variantLabel(task.variant, n) : `${stageLabel(task)}${task.component ? ' ' + task.component : ''}`;
    const own = notes(task);
    return own.length ? `${label} (${own.join(', ')})` : label;
}
/** Gate grid coordinates of a task: stage, row (component and platform) and column (variant). */
export const gridCell = (task: LogicalTask, n: Naming): [string, string, string] => [stageLabel(task), [task.component, task.platform ? platformLabel(task.runner, n) : undefined].filter(Boolean).join(' · '), task.variant ? variantLabel(task.variant, n) : ''];
