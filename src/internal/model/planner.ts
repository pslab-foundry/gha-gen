import type { ExecutionPlan, LogicalTask, Strategy } from '../../api/task.js';
import { topologicalOrder } from './graph.js';
import { validId } from './validation.js';
/** Conservative deterministic grouping: identical predecessors imply safe contractions. */
export function planTasks(tasks: readonly LogicalTask[], strategy: Strategy = 'by-runtime'): ExecutionPlan {
    if (!['parallel', 'by-runtime', 'compact'].includes(strategy))
        throw new Error(`Unknown strategy: ${strategy}`);
    const ordered = topologicalOrder(tasks, t => t.id, t => t.needs);
    const groups = new Map<string, LogicalTask[]>();
    for (const task of ordered) {
        if (!validId(task.id))
            throw new Error(`Invalid task id: ${task.id}`);
        if (!task.operations.length)
            throw new Error(`Task ${task.id} has no operations`);
        const key = strategy === 'parallel' || task.isolated || task.trust !== 'validation' ? JSON.stringify(['single', task.id]) : JSON.stringify([
            'group', task.runner, strategy === 'by-runtime' ? task.family : '', task.backend, task.setupKey,
            Object.entries(task.backendOptions ?? {}).sort(), task.trust, Object.entries(task.permissions).sort(), [...new Set(task.needs)].sort(), task.condition ?? '', task.setup ?? [],
        ]);
        const existing = groups.get(key);
        if (existing)
            existing.push(task);
        else
            groups.set(key, [task]);
    }
    const owner = new Map<string, string>();
    for (const group of groups.values())
        for (const task of group)
            owner.set(task.id, group[0]!.id);
    const jobs = [...groups.values()].map(group => ({ id: group[0]!.id, tasks: group, needs: [...new Set(group.flatMap(t => t.needs.map(d => owner.get(d)!)))].sort() }));
    return { strategy, jobs: topologicalOrder(jobs, j => j.id, j => j.needs) };
}
