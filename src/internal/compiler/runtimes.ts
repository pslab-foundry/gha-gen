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
