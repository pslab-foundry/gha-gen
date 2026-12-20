import type { LogicalTask } from '../../api/task.js';
import { validId } from './validation.js';
/** Platform slug for ids: the runner label without `-latest` (`ubuntu`, `windows-11-arm`). */
export const platformSlug = (runner: string): string => runner.replace(/-latest$/, '');
const slug = (s: string): string => s.replace(/[^A-Za-z0-9_-]+/g, '-');
const common = <T>(values: readonly T[]): T | undefined => values.every(v => v === values[0]) ? values[0] : undefined;
/**
 * Candidate ids for a job, shortest first: stage, component and platform (each only when constant);
 * then the variant kind (`test-ubuntu-py`); then the variant (`test-ubuntu-py3-12`). Tasks without a stage
 * (custom modules) name their job after the first task.
 */
function candidates(tasks: readonly LogicalTask[]): string[] {
    if (tasks.some(t => !t.stage))
        return [slug(tasks[0]!.id)];
    const base = [[...new Set(tasks.map(t => t.stage!))].join('-'), common(tasks.map(t => t.component)), tasks.every(t => t.platform) ? common(tasks.map(t => platformSlug(t.runner))) : undefined].filter((p): p is string => Boolean(p));
    const kind = common(tasks.map(t => t.variant?.kind)), variant = common(tasks.map(t => t.variant?.slug));
    return [...new Set([base, kind ? [...base, kind] : [], variant ? [...base, variant] : []].filter(p => p.length).map(p => slug(p.join('-'))))];
}
/** The shortest ids that tell jobs apart; `fixed` ids (manual groups) are kept as they are. */
export function jobIds(groups: readonly (readonly LogicalTask[])[], fixed: readonly (string | undefined)[] = []): string[] {
    const options = groups.map(candidates);
    const level = groups.map(() => 0);
    const current = (): string[] => groups.map((_, i) => fixed[i] ?? options[i]![level[i]!]!);
    for (;;) {
        const ids = current();
        const clash = ids.map((id, i) => fixed[i] === undefined && level[i]! < options[i]!.length - 1 && ids.filter(x => x === id).length > 1);
        if (!clash.includes(true))
            break;
        clash.forEach((c, i) => { if (c) level[i]!++; });
    }
    const used = new Set(fixed.filter((f): f is string => f !== undefined));
    return current().map((id, i) => {
        if (fixed[i] !== undefined)
            return id;
        const base = validId(id) ? id : `job-${id}`;
        let unique = base;
        for (let n = 2; used.has(unique); n++)
            unique = `${base}-${n}`;
        used.add(unique);
        return unique;
    });
}
