import { createHash, randomUUID } from 'node:crypto';
import { lstatSync, readFileSync, realpathSync, mkdirSync, writeFileSync, renameSync, unlinkSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import type { ChangePlan, FileChange } from '../../api/reconciliation.js';
import { generatedHeader } from './files.js';
const lockPath = '.github/gha-gen.lock.json';
const version = (JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8')) as {
    version: string;
}).version;
const hash = (text: string): string => createHash('sha256').update(text).digest('hex');
function managedPath(path: string): void {
    if (!/^\.github\/workflows\/[A-Za-z0-9][A-Za-z0-9_.-]*\.ya?ml$/.test(path))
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
function loadLock(raw: string | null): Map<string, string> {
    const result = new Map<string, string>();
    if (raw === null)
        return result;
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
    return result;
}
function change(path: string, before: string | null, after: string | null): FileChange {
    return { path, before, after, kind: before === after ? 'unchanged' : before === null ? 'create' : after === null ? 'delete' : 'update' };
}
/** Compute all changes without modifying the filesystem; reject every conflict before applying. */
export function reconcile(repository: string, files: Readonly<Record<string, string>>): ChangePlan {
    const root = realpathSync(resolve(repository));
    for (const [p, text] of Object.entries(files)) {
        managedPath(p);
        if (!text.startsWith(generatedHeader))
            throw new Error(`Missing generated header for ${p}`);
    }
    const oldLock = read(root, lockPath), old = loadLock(oldLock);
    const paths = [...new Set([...old.keys(), ...Object.keys(files)])].sort();
    const changes: FileChange[] = [];
    for (const p of paths) {
        const before = read(root, p), after = Object.hasOwn(files, p) ? files[p]! : null;
        if (before !== null) {
            if (!old.has(p))
                throw new Error(`Unmanaged file collision: ${p}`);
            if (!before.startsWith(generatedHeader) || hash(before) !== old.get(p))
                throw new Error(`Managed file modified: ${p}`);
        }
        changes.push(change(p, before, after));
    }
    const hashes = Object.fromEntries(Object.keys(files).sort().map(p => [p, hash(files[p]!)]));
    const newLock = JSON.stringify({ schemaVersion: 1, generatorVersion: version, files: hashes }, null, 2) + '\n';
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
