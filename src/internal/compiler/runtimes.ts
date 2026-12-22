/**
 * Supported (not end-of-life) release lines per runtime, from endoflife.date on 2026-12-19.
 * shortcut: maintained by hand like the action catalog; refresh when a line is released or reaches end of life.
 */
const releaseLines: Readonly<Record<Runtime, readonly { readonly version: string; readonly lts?: true }[]>> = {
    node: [{ version: '22', lts: true }, { version: '24', lts: true }, { version: '26', lts: true }],
    python: [{ version: '3.11' }, { version: '3.12' }, { version: '3.13' }, { version: '3.14' }, { version: '3.15' }],
    java: [{ version: '8', lts: true }, { version: '11', lts: true }, { version: '17', lts: true }, { version: '21', lts: true }, { version: '25', lts: true }, { version: '27' }],
};
export type Runtime = 'node' | 'python' | 'java';
const compare = (a: string, b: string): number => {
    const x = a.split('.').map(Number), y = b.split('.').map(Number);
    for (let i = 0; i < Math.max(x.length, y.length); i++)
        if ((x[i] ?? 0) !== (y[i] ?? 0))
            return (x[i] ?? 0) - (y[i] ?? 0);
    return 0;
};
/** Expand `>=X[.Y][.x]` and `lts>=X[.Y][.x]` into the supported release lines from the bound up; keep exact versions. */
export function expandVersions(runtime: Runtime, entries: readonly string[], where: string): string[] {
    const result: string[] = [];
    for (const entry of entries) {
        const range = /^(lts)?>=(\d+(?:\.\d+)?)(?:\.x)?$/.exec(entry.replace(/\s+/g, ''));
        if (!range) {
            if (/[<>=*^~|\s]/.test(entry))
                throw new Error(`${where}: unsupported version set ${entry}; use an exact version, >=X, >=X.Y or lts>=X`);
            result.push(entry);
            continue;
        }
        if (range[1] && !releaseLines[runtime].some(l => l.lts))
            throw new Error(`${where}: ${runtime} has no LTS release lines`);
        const lines = releaseLines[runtime].filter(l => compare(l.version, range[2]!) >= 0 && (!range[1] || l.lts)).map(l => l.version);
        if (!lines.length)
            throw new Error(`${where}: ${entry} matches no supported ${runtime} release line (latest known: ${releaseLines[runtime].at(-1)!.version})`);
        result.push(...lines);
    }
    return [...new Set(result)];
}

/**
 * Latest release of each line, from endoflife.date on 2026-12-22: what a version the configuration leaves open runs.
 * Renovate keeps it current in this repository. Java stays with setup-java: vendors number their releases differently.
 */
export const latestReleases: Readonly<Record<'node' | 'python', Readonly<Record<string, string>>>> = {
    node: { 22: '22.24.0', 24: '24.24.0', 26: '26.15.1' },
    // Quoted: as numbers, 3.10 would read as 3.1.
    python: { '3.11': '3.11.18', '3.12': '3.12.16', '3.13': '3.13.18', '3.14': '3.14.11', '3.15': '3.15.3' }, // eslint-disable-line @stylistic/quote-props
};
/** A version as run (`exact`) and the part of it the configuration fixed, which Renovate must keep. */
export interface ResolvedVersion { readonly runtime: Runtime; readonly fixed: string; readonly exact: string }
/**
 * The latest known release that starts with `written` (`22` → 22.y.z, `3.12` → 3.12.z); full versions, Java and
 * versions the catalog does not know stay as written, for the setup action to resolve.
 */
export function resolveVersion(runtime: Runtime, written: string): Omit<ResolvedVersion, 'runtime'> {
    if (runtime === 'java' || written.split('.').length >= 3)
        return { exact: written, fixed: written };
    const line = runtime === 'python' ? written.split('.').slice(0, 2).join('.') : written.split('.')[0]!;
    const latest = latestReleases[runtime][line];
    return { exact: latest !== undefined && latest.startsWith(`${written}.`) ? latest : written, fixed: written };
}
/** A resolver that records what it resolved: the versions a compilation runs. */
export function versionLog(): { readonly resolve: (runtime: Runtime, written: string) => string; readonly versions: () => ResolvedVersion[] } {
    const seen = new Map<string, ResolvedVersion>();
    return {
        resolve: (runtime, written) => {
            const resolved = { runtime, ...resolveVersion(runtime, written) };
            seen.set(`${runtime}:${written}`, resolved);
            return resolved.exact;
        },
        versions: () => [...seen.values()].toSorted((a, b) => `${a.runtime}:${a.fixed}`.localeCompare(`${b.runtime}:${b.fixed}`)),
    };
}
