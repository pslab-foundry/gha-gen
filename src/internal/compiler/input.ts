import type { Step } from '../../api/workflow.js';
export type Dict = Readonly<Record<string, unknown>>;
export function object(v: unknown, where: string): Dict {
    if (typeof v !== 'object' || v === null || Array.isArray(v) || (Object.getPrototypeOf(v) !== Object.prototype && Object.getPrototypeOf(v) !== null))
        throw new Error(`${where}: expected object`);
    for (const k of Object.keys(v))
        if (['__proto__', 'constructor', 'prototype'].includes(k))
            throw new Error(`${where}: reserved key ${k}`);
    return v as Dict;
}
export function keys(v: Dict, allowed: readonly string[], where: string): void {
    for (const key of Object.keys(v))
        if (!allowed.includes(key))
            throw new Error(`${where}: unknown option ${key}`);
}
export function string(v: unknown, where: string, fallback?: string): string {
    if (v === undefined && fallback !== undefined)
        return fallback;
    if (typeof v === 'number' || typeof v === 'boolean')
        throw new Error(`${where}: expected string, got ${typeof v} ${String(v)}; quote it in YAML (e.g. '3.10')`);
    if (typeof v !== 'string' || !v.trim() || v.includes('\0'))
        throw new Error(`${where}: expected nonempty string`);
    return v;
}
export function boolean(v: unknown, where: string, fallback = false): boolean {
    if (v === undefined)
        return fallback;
    if (typeof v !== 'boolean')
        throw new Error(`${where}: expected boolean`);
    return v;
}
export function strings(v: unknown, where: string, fallback?: readonly string[], allowEmpty = false): string[] {
    if (v === undefined && fallback !== undefined)
        return [...fallback];
    if (!Array.isArray(v) || (!v.length && !allowEmpty))
        throw new Error(`${where}: expected ${allowEmpty ? '' : 'nonempty '}string array`);
    const result = v.map(x => string(x, where));
    if (new Set(result).size !== result.length)
        throw new Error(`${where}: duplicate values`);
    return result;
}
export function choice<T extends string>(v: unknown, where: string, allowed: readonly T[], fallback: T): T {
    const result = string(v, where, fallback);
    if (!(allowed as readonly string[]).includes(result))
        throw new Error(`${where}: expected one of ${allowed.join(', ')}`);
    return result as T;
}
export function path(v: unknown, where: string, fallback = '.'): string {
    const p = string(v, where, fallback);
    if (!/^[\w./-]+$/.test(p) || p.startsWith('/') || p.split('/').includes('..') || p.split('/').includes('.git'))
        throw new Error(`${where}: expected safe repository-relative path`);
    return p;
}
export function id(v: unknown, where: string): string {
    const s = string(v, where);
    if (!/^[A-Za-z][A-Za-z0-9_-]*$/.test(s) || ['constructor', 'prototype', '__proto__'].includes(s))
        throw new Error(`${where}: invalid identifier ${s}`);
    return s;
}
/** Shell commands: a command, or `{name, run}` to name its step. */
export function commands(v: unknown, where: string, fallback?: readonly string[], allowEmpty = false): { readonly run: string; readonly name?: string }[] {
    if (v === undefined && fallback !== undefined)
        return fallback.map(run => ({ run }));
    if (!Array.isArray(v) || (!v.length && !allowEmpty))
        throw new Error(`${where}: expected ${allowEmpty ? '' : 'nonempty '}array of commands`);
    return v.map(item => {
        if (typeof item !== 'object')
            return { run: string(item, where) };
        const c = object(item, where);
        keys(c, ['name', 'run'], where);
        return { run: string(c['run'], where), name: string(c['name'], where) };
    });
}
export function env(v: unknown, where: string): Record<string, string> {
    if (v === undefined)
        return {};
    const out: Record<string, string> = {};
    for (const [k, value] of Object.entries(object(v, where))) {
        if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(k))
            throw new Error(`${where}: invalid environment name ${k}`);
        if (typeof value !== 'string')
            throw new Error(`${where}: expected string for ${k}`);
        out[k] = value;
    }
    return out;
}
export function setup(v: unknown, where: string): Step[] {
    if (v === undefined)
        return [];
    if (!Array.isArray(v))
        throw new Error(`${where}: expected steps array`);
    return v.map(item => {
        const s = object(item, where);
        keys(s, ['name', 'run', 'uses', 'with', 'env', 'shell', 'working-directory'], where);
        const step: Step = { ...(s['run'] !== undefined ? { run: string(s['run'], where) } : {}), ...(s['uses'] !== undefined ? { uses: string(s['uses'], where) } : {}), ...(s['name'] !== undefined ? { name: string(s['name'], where) } : {}), ...(s['shell'] !== undefined ? { shell: string(s['shell'], where) } : {}), ...(s['working-directory'] !== undefined ? { 'working-directory': path(s['working-directory'], where) } : {}), ...(s['env'] !== undefined ? { env: env(s['env'], where) } : {}), ...(s['with'] !== undefined ? { with: scalarMap(s['with'], where) } : {}) };
        if (Boolean(step.run) === Boolean(step.uses))
            throw new Error(`${where}: step must have exactly one run/uses`);
        return step;
    });
}
export function scalarMap(v: unknown, where: string): Record<string, string | number | boolean> {
    const result: Record<string, string | number | boolean> = {};
    for (const [k, value] of Object.entries(object(v, where))) {
        if (typeof value !== 'string' && typeof value !== 'boolean' && (typeof value !== 'number' || !Number.isFinite(value)))
            throw new Error(`${where}: expected scalar for ${k}`);
        result[k] = value;
    }
    return result;
}
export function runnerList(v: unknown, where: string, fallback: readonly string[]): string[] {
    return strings(v, where, fallback).map(r => {
        if (!/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(r))
            throw new Error(`${where}: invalid runner ${r}`);
        return r;
    });
}
export function token(v: string, where: string): string {
    if (!/^[A-Za-z0-9][A-Za-z0-9_.:-]*$/.test(v))
        throw new Error(`${where}: unsafe token ${v}`);
    return v;
}
