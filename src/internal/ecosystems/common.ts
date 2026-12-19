import type { ModuleContext } from '../../api/configuration.js';
import type { LogicalTask, Operation } from '../../api/task.js';
import type { Step } from '../../api/workflow.js';
import { boolean, id, keys, object, strings } from '../compiler/input.js';
export const runners = ['ubuntu-latest', 'windows-latest', 'macos-latest'];
export function suffix(value: string): string { return value.replace(/[^A-Za-z0-9_-]/g, '_'); }
export function task(c: ModuleContext, suffixId: string, runner: string, family: string, operations: readonly Operation[], other: Partial<LogicalTask> = {}): LogicalTask {
    const label = other.label ?? suffixId;
    return { id: `${c.id}_${suffixId}`, name: `${c.id}: ${label}`, label, runner, family, backend: 'shell', setupKey: c.path, trust: 'validation', permissions: { contents: 'read' }, needs: [], operations, origin: c.profile, ...other };
}
export function command(c: ModuleContext, command: string, env?: Readonly<Record<string, string>>, name?: string): Operation { return { kind: 'command', command, cwd: c.path, ...(env ? { env } : {}), ...(name ? { name } : {}) }; }
export function artifacts(c: ModuleContext, raw: unknown): Operation[] {
    if (raw === undefined)
        return [];
    if (!Array.isArray(raw))
        throw new Error('artifacts: expected array');
    return raw.map(a => {
        const v = object(a, 'artifact');
        keys(v, ['name', 'paths', 'always', 'retentionDays'], 'artifact');
        const name = id(v.name, 'artifact name');
        const paths = strings(v.paths, 'artifact paths').map(p => { if (p.startsWith('/') || p.startsWith('~') || p.includes('\\') || /^[A-Za-z]:/.test(p) || p.includes('${{') || p.split('/').includes('..') || /[\r\n]/.test(p))
            throw new Error(`Unsafe artifact path: ${p}`); return (c.path === '.' ? '' : c.path + '/') + p; });
        const retention = v.retentionDays ?? 30;
        if (typeof retention !== 'number' || !Number.isInteger(retention) || retention < 1 || retention > 90)
            throw new Error('retentionDays must be 1..90');
        const always = boolean(v.always, 'artifact always');
        const step: Step = { name: `Upload ${name}`, uses: c.action('upload'), with: { name, path: paths.join('\n'), 'retention-days': retention, 'if-no-files-found': always ? 'warn' : 'error' }, ...(always ? { if: '!cancelled()' } : {}) };
        return { kind: 'steps', steps: [step] };
    });
}
