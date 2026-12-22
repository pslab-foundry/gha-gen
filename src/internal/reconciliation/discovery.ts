import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
export interface Discovery {
    readonly profiles: readonly string[];
    readonly evidence: readonly string[];
    /** Suggested profile options inferred from project metadata; absent when defaults apply. */
    readonly options: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
}
/** Maintained CPython minor versions considered for requires-python hints (3.10 reached end of life in October 2026). */
const cpython = ['3.11', '3.12', '3.13', '3.14', '3.15'];
const npmScripts = ['build', 'lint', 'check', 'test'];
/** Interpret simple requires-python bounds (>=, >, <, <=, ~=); return undefined for anything else. */
export function pythonVersions(spec: string): string[] | undefined {
    const minor = (v: string) => Number(v.split('.')[1]);
    let versions = cpython;
    for (const clause of spec.split(',').map(s => s.trim()).filter(Boolean)) {
        const m = /^(>=|>|<=|<|~=)\s*3\.(\d+)(\.\d+)?$/.exec(clause);
        if (!m)
            return undefined;
        const bound = Number(m[2]);
        // ~=3.13 allows any later 3.x; ~=3.13.1 stays on 3.13.
        const keep = { '>=': (n: number) => n >= bound, '~=': (n: number) => m[3] ? n === bound : n >= bound, '>': (n: number) => n > bound, '<': (n: number) => n < bound, '<=': (n: number) => n <= bound }[m[1] as '>='];
        versions = versions.filter(v => keep(minor(v)));
    }
    return versions.length ? versions : undefined;
}
export function inspectRepository(root: string): Discovery {
    const profiles: string[] = [], evidence: string[] = [], options: Record<string, Record<string, unknown>> = {};
    const has = (p: string) => existsSync(join(root, p));
    const read = (p: string) => has(p) ? readFileSync(join(root, p), 'utf8') : '';
    if (has('gradlew') && (has('settings.gradle.kts') || has('settings.gradle'))) {
        const multiplatform = /kotlin[("'.-]+multiplatform/.test(read('build.gradle.kts') + read('build.gradle'));
        profiles.push(multiplatform ? 'kotlin-mpp' : 'kotlin-jvm');
        evidence.push(`Gradle wrapper and settings${multiplatform ? ' with the Kotlin Multiplatform plugin' : ''}; verify JVM/MPP targets explicitly`);
    }
    if (has('pyproject.toml') && has('uv.lock')) {
        profiles.push('python-uv');
        const spec = /^\s*requires-python\s*=\s*["']([^"']+)["']/m.exec(read('pyproject.toml'))?.[1];
        const versions = spec === undefined ? undefined : pythonVersions(spec);
        if (versions)
            options['python-uv'] = { versions };
        evidence.push(`pyproject.toml and uv.lock${spec ? `; requires-python ${spec}` : ''}; verify interpreter versions and Poe aliases`);
    }
    const tex = readdirSync(root).filter(p => p.endsWith('.tex'));
    if (tex.length) {
        profiles.push('latex-paper');
        evidence.push('Top-level TeX sources: ' + tex.toSorted().join(', '));
    }
    if (has('package.json') && !profiles.length) {
        profiles.push('typescript-npm');
        let scripts: string[] = [];
        try {
            const pkg = JSON.parse(read('package.json')) as { scripts?: Record<string, unknown> };
            scripts = npmScripts.filter(s => typeof pkg.scripts?.[s] === 'string');
        }
        catch { /* leave defaults to the user */ }
        if (scripts.length && has('package-lock.json'))
            options['typescript-npm'] = { scripts };
        evidence.push(`package.json${scripts.length ? ` with scripts ${scripts.join(', ')}` : ''}; verify application scripts, not just release tooling`);
    }
    return { profiles, evidence, options };
}
