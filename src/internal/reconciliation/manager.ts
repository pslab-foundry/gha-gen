import { createHash, randomUUID } from 'node:crypto';
import { lstatSync, readFileSync, realpathSync, mkdirSync, writeFileSync, renameSync, unlinkSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import type { ChangePlan, FileChange } from '../../api/reconciliation.js';
import { headerFor } from './files.js';
const lockPath = '.github/gha-gen.lock.json';
const version = (JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8')) as {
    version: string;
}).version;
const hash = (text: string): string => createHash('sha256').update(text).digest('hex');
/** `uses:` lines of remote actions: indentation, action path, and the ref with its optional version comment. */
const usesLine = /^(\s*(?:- )?uses: )([\w.-]+\/[\w./-]+)@(\S+(?: # \S+)?)$/gm;
/** Ownership ignores action refs, so bots (e.g. Renovate) may bump them in generated workflows. */
const normalize = (text: string): string => text.replace(usesLine, '$1$2');
/** The single ref used for each action path; paths used with several refs are left out. */
function actionRefs(text: string): Record<string, string> {
    const seen = new Map<string, Set<string>>();
    for (const [, , path, ref] of text.matchAll(usesLine))
        seen.set(path!, (seen.get(path!) ?? new Set()).add(ref!));
    return Object.fromEntries([...seen.keys()].sort().filter(path => seen.get(path)!.size === 1).map(path => [path, [...seen.get(path)!][0]!]));
}
function managedPath(path: string): void {
    if (!/^\.github\/workflows\/[A-Za-z0-9][A-Za-z0-9_.-]*\.ya?ml$/.test(path) && !/^\.github\/scripts\/[a-z0-9][a-z0-9-]*\.sh$/.test(path) && path !== '.github/renovate.json5' && path !== '.releaserc.yaml')
        throw new Error(`Invalid managed path: ${path}`);
}
function safeTarget(root: string, relative: string): string {
    if (relative !== lockPath)
        managedPath(relative);
    let target = root;
    const parts = relative.split('/');
    for (const [i, p] of parts.entries()) {
        target = join(target, p);
        try {
            const stat = lstatSync(target);
            if (stat.isSymbolicLink())
                throw new Error(`Refusing symlink: ${relative}`);
            if (i < parts.length - 1 && !stat.isDirectory())
                throw new Error(`Not a directory: ${target}`);
            if (i === parts.length - 1 && !stat.isFile())
                throw new Error(`Not a regular file: ${target}`);
        }
        catch (e) {
            if ((e as NodeJS.ErrnoException).code !== 'ENOENT')
                throw e;
        }
    }
    return target;
}
function read(root: string, path: string): string | null {
    const target = safeTarget(root, path);
    try {
        return readFileSync(target, 'utf8');
    }
    catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'ENOENT')
            return null;
        throw e;
    }
}
interface Lock {
    readonly files: Map<string, string>;
    readonly actions: Readonly<Record<string, Readonly<Record<string, string>>>>;
}
function loadLock(raw: string | null): Lock {
    const result = new Map<string, string>();
    if (raw === null)
        return { files: result, actions: {} };
    let lock: unknown;
    try {
        lock = JSON.parse(raw);
    }
    catch {
        throw new Error('Invalid managed-file lock JSON');
    }
    if (typeof lock !== 'object' || lock === null || !('schemaVersion' in lock) || lock.schemaVersion !== 1 || !('files' in lock) || typeof lock.files !== 'object' || lock.files === null || Array.isArray(lock.files))
        throw new Error('Invalid managed-file lock schema');
    for (const [p, h] of Object.entries(lock.files)) {
        managedPath(p);
        if (typeof h !== 'string' || !/^([a-f0-9]{64})$/.test(h))
            throw new Error(`Invalid lock hash for ${p}`);
        result.set(p, h);
    }
    const actions = 'actions' in lock ? lock.actions : {};
    if (typeof actions !== 'object' || actions === null || Array.isArray(actions))
        throw new Error('Invalid managed-file lock schema');
    for (const [p, refs] of Object.entries(actions)) {
        managedPath(p);
        if (typeof refs !== 'object' || refs === null || Array.isArray(refs) || Object.values(refs).some(r => typeof r !== 'string'))
            throw new Error(`Invalid lock action refs for ${p}`);
    }
    return { files: result, actions: actions as Lock['actions'] };
}
function change(path: string, before: string | null, after: string | null): FileChange {
    return { path, before, after, kind: before === after ? 'unchanged' : before === null ? 'create' : after === null ? 'delete' : 'update' };
}
/** Keep a ref changed in the repository while the generator still emits the ref it emitted last time; otherwise the generator wins. */
function adoptBumpedRefs(generated: string, existing: Readonly<Record<string, string>>, previous: Readonly<Record<string, string>>): string {
    return generated.replace(usesLine, (line, prefix: string, path: string, ref: string) => {
        const current = existing[path];
        return current !== undefined && Object.hasOwn(previous, path) && previous[path] === ref && current !== ref ? `${prefix}${path}@${current}` : line;
    });
}
/** Compute all changes without modifying the filesystem; reject every conflict before applying. */
export function reconcile(repository: string, files: Readonly<Record<string, string>>): ChangePlan {
    const root = realpathSync(resolve(repository));
    for (const [p, text] of Object.entries(files)) {
        managedPath(p);
        if (!text.startsWith(headerFor(p)))
            throw new Error(`Missing generated header for ${p}`);
    }
    const oldLock = read(root, lockPath), { files: old, actions: oldActions } = loadLock(oldLock);
    const paths = [...new Set([...old.keys(), ...Object.keys(files)])].sort();
    const changes: FileChange[] = [];
    for (const p of paths) {
        const before = read(root, p);
        let after = Object.hasOwn(files, p) ? files[p]! : null;
        if (before !== null) {
            if (!old.has(p))
                throw new Error(`Unmanaged file collision: ${p}`);
            // Full-text hashes come from locks written before refs were excluded from ownership.
            if (hash(normalize(before)) !== old.get(p) && hash(before) !== old.get(p))
                throw new Error(`Managed file modified: ${p}`);
            if (after !== null)
                after = adoptBumpedRefs(after, actionRefs(before), oldActions[p] ?? {});
        }
        changes.push(change(p, before, after));
    }
    const hashes = Object.fromEntries(Object.keys(files).sort().map(p => [p, hash(normalize(files[p]!))]));
    const actions = Object.fromEntries(Object.keys(files).sort().map(p => [p, actionRefs(files[p]!)]));
    const newLock = JSON.stringify({ schemaVersion: 1, generatorVersion: version, files: hashes, actions }, null, 2) + '\n';
    changes.push(change(lockPath, oldLock, newLock));
    return { root, changes };
}
/** Apply a preflighted plan. Check all snapshots again; individual replacements are atomic. */
export function applyChanges(plan: ChangePlan): void {
    for (const c of plan.changes)
        if (read(plan.root, c.path) !== c.before)
            throw new Error(`File changed since planning: ${c.path}`);
    for (const c of plan.changes) {
        if (c.kind === 'unchanged')
            continue;
        const target = safeTarget(plan.root, c.path);
        if (c.after === null) {
            unlinkSync(target);
            continue;
        }
        mkdirSync(dirname(target), { recursive: true });
        const temp = target + '.gha-gen-' + randomUUID();
        try {
            writeFileSync(temp, c.after, { flag: 'wx', mode: 0o644 });
            renameSync(temp, target);
        }
        catch (e) {
            try {
                unlinkSync(temp);
            }
            catch { /* no temporary file */ }
            throw e;
        }
    }
}
