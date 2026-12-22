import { createHash, randomUUID } from 'node:crypto';
import { lstatSync, readFileSync, realpathSync, mkdirSync, writeFileSync, renameSync, unlinkSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { parse, stringify } from 'yaml';
import type { ChangePlan, FileChange } from '../../api/reconciliation.js';
import { headerFor } from './files.js';
import { merge3 } from './merge.js';
import type { ResolvedVersion } from '../compiler/runtimes.js';
const lockPath = '.github/gha-gen.lock.yaml';
/** Lock of gha-gen 2.3 and earlier: read when there is no YAML lock, and replaced by it. */
const legacyLockPath = '.github/gha-gen.lock.json';
const parseLock = (raw: string): unknown => parse(raw, { version: '1.2', schema: 'core', uniqueKeys: true });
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
    if (relative !== lockPath && relative !== legacyLockPath)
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
    /** Each file as last generated: the base of three-way merges with the user's edits. */
    readonly bases: Map<string, string>;
}
const encode = (text: string): string => deflateRawSync(Buffer.from(text, 'utf8'), { level: 9 }).toString('base64');
function decode(path: string, data: unknown): string {
    if (typeof data !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(data))
        throw new Error(`Invalid lock base for ${path}`);
    try {
        return inflateRawSync(Buffer.from(data, 'base64')).toString('utf8');
    }
    catch {
        throw new Error(`Invalid lock base for ${path}`);
    }
}
function loadLock(raw: string | null): Lock {
    const result = new Map<string, string>();
    if (raw === null)
        return { files: result, actions: {}, bases: new Map() };
    let lock: unknown;
    try {
        lock = parseLock(raw);
    }
    catch {
        throw new Error('Invalid managed-file lock YAML');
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
    for (const [p, refs] of Object.entries(actions as Record<string, unknown>)) {
        managedPath(p);
        if (typeof refs !== 'object' || refs === null || Array.isArray(refs) || Object.values(refs).some(r => typeof r !== 'string'))
            throw new Error(`Invalid lock action refs for ${p}`);
    }
    const bases = 'bases' in lock ? lock.bases : {};
    if (typeof bases !== 'object' || bases === null || Array.isArray(bases))
        throw new Error('Invalid managed-file lock schema');
    const decoded = new Map<string, string>();
    for (const [p, data] of Object.entries(bases)) {
        managedPath(p);
        decoded.set(p, decode(p, data));
    }
    return { files: result, actions: actions as Lock['actions'], bases: decoded };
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
/** Point the user's pins at the generator's new ones where the generator changed its own pin since the base. */
function followGeneratorRefs(text: string, previous: Readonly<Record<string, string>>, next: Readonly<Record<string, string>>): string {
    return text.replace(usesLine, (line, prefix: string, path: string) => Object.hasOwn(previous, path) && Object.hasOwn(next, path) && previous[path] !== next[path] ? `${prefix}${path}@${next[path]}` : line);
}
/** Exact runtime releases as the generated files write them, with what precedes each: the slots Renovate updates. */
const releaseSlot = /(node-version: "?|python-version: "?|--python )(\d+\.\d+\.\d+)\b/g;
const newer = (a: string, b: string): boolean => {
    const x = a.split('.').map(Number), y = b.split('.').map(Number);
    const i = x.findIndex((n, k) => n !== y[k]);
    return i >= 0 && x[i]! > y[i]!;
};
/**
 * Settle the releases the repository (Renovate) bumped since `base`, so that regeneration never conflicts with them.
 * A bump stays, in place of the generator's release, if it is newer and every configured version resolved to that
 * release leaves it open (`22` → 22.y.z): a release shared with a fixed version stays fixed. Otherwise the bump is
 * undone and the configuration wins. Renovate edits releases in place, so base and repository align slot by slot;
 * the generator's releases are matched by value, whatever slots the configuration added or removed.
 */
function settleReleases(base: string, current: string, generated: string, versions: readonly ResolvedVersion[]): [string, string] {
    const slots = (text: string): string[][] => [...text.matchAll(releaseSlot)].map(m => [m[1]!, m[2]!]);
    const [b, c] = [slots(base), slots(current)];
    if (c.length !== b.length || b.some((s, i) => s[0] !== c[i]![0]))
        return [current, generated];
    const releases = new Set(slots(generated).map(s => s[1]!));
    const allows = (theirs: string, mine: string): boolean => {
        const constraints = versions.filter(v => v.exact === theirs);
        return constraints.length > 0 && constraints.every(v => v.fixed !== v.exact && mine.startsWith(`${v.fixed}.`)) && newer(mine, theirs);
    };
    const adopted = new Map<string, string>(), undone = new Map<number, string>();
    b.forEach(([, was], i) => {
        const mine = c[i]![1]!;
        if (mine === was)
            return;
        const theirs = [...releases].filter(r => allows(r, mine));
        if (theirs.length === 0)
            undone.set(i, was!);
        for (const release of theirs)
            if (!adopted.has(release) || newer(mine, adopted.get(release)!))
                adopted.set(release, mine);
    });
    let i = 0;
    return [current.replace(releaseSlot, (slot, prefix: string) => {
        const was = undone.get(i++);
        return was === undefined ? slot : prefix + was;
    }), generated.replace(releaseSlot, (slot, prefix: string, release: string) => {
        const mine = adopted.get(release);
        return mine === undefined ? slot : prefix + mine;
    })];
}
/**
 * Compute all changes without modifying the filesystem. Edited managed files are merged with the new output against
 * the output they were generated as; a file whose edits overlap the generator's changes is listed in `conflicts`, and
 * its planned content is the generated one.
 */
export function reconcile(repository: string, files: Readonly<Record<string, string>>, versions: readonly ResolvedVersion[] = []): ChangePlan {
    const root = realpathSync(resolve(repository));
    for (const [p, text] of Object.entries(files)) {
        managedPath(p);
        if (!text.startsWith(headerFor(p)))
            throw new Error(`Missing generated header for ${p}`);
    }
    const oldLock = read(root, lockPath), legacyLock = read(root, legacyLockPath);
    const { files: old, actions: oldActions, bases } = loadLock(oldLock ?? legacyLock);
    const paths = [...new Set([...old.keys(), ...Object.keys(files)])].sort();
    const changes: FileChange[] = [], conflicts: string[] = [];
    for (const p of paths) {
        const before = read(root, p);
        const generated = Object.hasOwn(files, p) ? files[p]! : null;
        let after = generated;
        if (before !== null) {
            if (!old.has(p))
                throw new Error(`Unmanaged file collision: ${p}`);
            // Checkouts with Windows line endings are not edits.
            const current = before.replaceAll('\r\n', '\n'), base = bases.get(p);
            // Locks without bases (older versions) prove only that a file is unedited, ignoring action refs.
            const edited = base !== undefined ? current !== base : hash(normalize(before)) !== old.get(p) && hash(before) !== old.get(p);
            if (!edited)
                after = generated === null ? null : adoptBumpedRefs(generated, actionRefs(before), oldActions[p] ?? {});
            else if (generated === null || base === undefined)
                conflicts.push(p);
            else {
                // Action pins: the generator's own changes win; otherwise the user's (or a bot's) choice stays.
                const previous = actionRefs(base), next = actionRefs(generated);
                const [mine, theirs] = settleReleases(base, followGeneratorRefs(current, previous, next), adoptBumpedRefs(generated, actionRefs(current), previous), versions);
                const merged = merge3(base, mine, theirs);
                if (merged === null)
                    conflicts.push(p);
                else
                    after = merged === current ? before : merged;
            }
        }
        changes.push(change(p, before, after));
    }
    const sorted = Object.keys(files).sort();
    const lock = { schemaVersion: 1, generatorVersion: version, files: Object.fromEntries(sorted.map(p => [p, hash(normalize(files[p]!))])), actions: Object.fromEntries(sorted.map(p => [p, actionRefs(files[p]!)])) };
    const plain = JSON.stringify({ ...lock, bases: Object.fromEntries(sorted.map(p => [p, files[p]!])) });
    // An equivalent lock is kept byte for byte, whatever the local zlib's encoding of the bases.
    const same = oldLock !== null && (() => { const parsed = parseLock(oldLock) as Record<string, unknown>; return JSON.stringify({ ...parsed, bases: Object.fromEntries(bases) }) === plain; })();
    const newLock = same ? oldLock : stringify({ ...lock, bases: Object.fromEntries(sorted.map(p => [p, encode(files[p]!)])) }, { lineWidth: 0 });
    changes.push(change(lockPath, oldLock, newLock));
    if (legacyLock !== null)
        changes.push(change(legacyLockPath, legacyLock, null));
    return { root, changes, conflicts };
}
/** Apply a preflighted plan. Check all snapshots again; individual replacements are atomic. */
export function applyChanges(plan: ChangePlan, options: { readonly overwrite?: boolean } = {}): void {
    if (plan.conflicts.length && !options.overwrite)
        throw new Error(`Conflicting edits in ${plan.conflicts.join(', ')}: overwrite them with the generated content, or cancel and reconcile them by hand`);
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
