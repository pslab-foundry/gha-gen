import type { ExecutionPlan, LogicalTask, Strategy } from '../../api/task.js';
import { topologicalOrder } from './graph.js';
import { validId } from './validation.js';
import { jobIds } from './naming.js';
export interface PlanOptions {
    /** Manual allocation: job id -> task id patterns (`*` matches any characters). */
    readonly groups?: Readonly<Record<string, readonly string[]>>;
}
/** Fields that must be equal for tasks to share a job (stages never mix); `family` only matters for by-runtime grouping. */
const compatibility = (task: LogicalTask, family: string): string => JSON.stringify([
    task.stage ?? '', task.runner, family, task.backend, task.setupKey, Object.entries(task.backendOptions ?? {}).sort(), task.trust,
    Object.entries(task.permissions).sort(), [...new Set(task.needs)].sort(), task.condition ?? '', task.setup ?? [],
]);
export const pattern = (glob: string): RegExp => new RegExp(`^${glob.split('*').map(s => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`);
/** Assign tasks to manual groups, rejecting unmatched patterns, overlaps and invalid names. */
function manualGroups(tasks: readonly LogicalTask[], groups: Readonly<Record<string, readonly string[]>>): Map<string, string> {
    const owner = new Map<string, string>();
    for (const [group, globs] of Object.entries(groups)) {
        if (!validId(group))
            throw new Error(`Invalid manual group id: ${group}`);
        if (tasks.some(t => t.id === group))
            throw new Error(`Manual group ${group} collides with a task id`);
        for (const glob of globs) {
            const matched = tasks.filter(t => pattern(glob).test(t.id));
            if (!matched.length)
                throw new Error(`Manual group ${group}: pattern ${glob} matches no task`);
            for (const t of matched) {
                if (owner.has(t.id) && owner.get(t.id) !== group)
                    throw new Error(`Task ${t.id} matches more than one group`);
                owner.set(t.id, group);
            }
        }
    }
    return owner;
}
/** Conservative deterministic grouping: identical predecessors imply safe contractions. */
export function planTasks(tasks: readonly LogicalTask[], strategy: Strategy = 'by-runtime', options: PlanOptions = {}): ExecutionPlan {
    if (!['parallel', 'by-runtime', 'compact'].includes(strategy))
        throw new Error(`Unknown strategy: ${strategy}`);
    const ordered = topologicalOrder(tasks, t => t.id, t => t.needs);
    const manual = manualGroups(ordered, options.groups ?? {});
    const groups = new Map<string, LogicalTask[]>();
    const names = new Map<string, string>();
    for (const task of ordered) {
        if (!/^[A-Za-z_][A-Za-z0-9_.-]*$/.test(task.id))
            throw new Error(`Invalid task id: ${task.id}`);
        if (!task.operations.length)
            throw new Error(`Task ${task.id} has no operations`);
        const group = manual.get(task.id);
        const shared = task.trust === 'validation' && !task.isolated;
        let key: string;
        if (group !== undefined) {
            if (!shared)
                throw new Error(`Manual group ${group}: task ${task.id} is isolated or privileged and incompatible with grouping`);
            key = JSON.stringify(['manual', group]);
            const first = groups.get(key)?.[0];
            if (first && compatibility(first, '') !== compatibility(task, ''))
                throw new Error(`Manual group ${group}: task ${task.id} is incompatible with ${first.id} (runner, setup, backend, permissions or dependencies differ)`);
            names.set(key, group);
        }
        else
            key = strategy === 'parallel' || !shared ? JSON.stringify(['single', task.id]) : JSON.stringify(['group', compatibility(task, strategy === 'by-runtime' ? task.family : '')]);
        const existing = groups.get(key);
        if (existing)
            existing.push(task);
        else
            groups.set(key, [task]);
    }
    // Automatic groups get the shortest stage/component/platform/variant id that tells them apart.
    const ids = jobIds([...groups.values()], [...groups.keys()].map(k => names.get(k)));
    [...groups.keys()].forEach((key, i) => names.set(key, ids[i]!));
    const owner = new Map<string, string>();
    for (const [key, group] of groups)
        for (const task of group)
            owner.set(task.id, names.get(key)!);
    const jobs = [...groups].map(([key, group]) => ({ id: names.get(key)!, tasks: group, needs: [...new Set(group.flatMap(t => t.needs.map(d => owner.get(d)!)))].sort() }));
    return { strategy, jobs: topologicalOrder(jobs, j => j.id, j => j.needs) };
}
