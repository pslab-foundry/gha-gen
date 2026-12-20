/** Pairs of equal lines `[i, j]` of a longest common subsequence of `a` and `b`, in increasing order. */
function matches(a: readonly string[], b: readonly string[]): [number, number][] {
    // Common prefix and suffix are matched directly; the table covers only the changed middle.
    let start = 0;
    while (start < a.length && start < b.length && a[start] === b[start])
        start++;
    let end = 0;
    while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end])
        end++;
    const n = a.length - start - end, m = b.length - start - end;
    // shortcut: quadratic table over the changed middle; fine for workflow-sized edits, use Myers' diff if files grow large.
    const table = new Uint32Array((n + 1) * (m + 1));
    for (let i = n - 1; i >= 0; i--)
        for (let j = m - 1; j >= 0; j--)
            table[i * (m + 1) + j] = a[start + i] === b[start + j] ? table[(i + 1) * (m + 1) + j + 1]! + 1 : Math.max(table[(i + 1) * (m + 1) + j]!, table[i * (m + 1) + j + 1]!);
    const result: [number, number][] = [];
    for (let i = 0; i < start; i++)
        result.push([i, i]);
    for (let i = 0, j = 0; i < n && j < m;) {
        if (a[start + i] === b[start + j]) {
            result.push([start + i, start + j]);
            i++;
            j++;
        }
        else if (table[(i + 1) * (m + 1) + j]! >= table[i * (m + 1) + j + 1]!)
            i++;
        else
            j++;
    }
    for (let k = end; k > 0; k--)
        result.push([a.length - k, b.length - k]);
    return result;
}
const same = (x: readonly string[], y: readonly string[]): boolean => x.length === y.length && x.every((line, i) => line === y[i]);
/**
 * Line-based three-way merge (diff3): changes of `ours` and `theirs` relative to `base` are combined when they touch
 * different regions or are identical. Returns null when both change the same region differently.
 */
export function merge3(base: string, ours: string, theirs: string): string | null {
    const o = base.split('\n'), a = ours.split('\n'), b = theirs.split('\n');
    const inA = new Map(matches(o, a)), inB = new Map(matches(o, b));
    const result: string[] = [];
    let i = 0, j = 0, k = 0;
    // Lines of the base kept by both sides are stable; the chunks between them are resolved one by one.
    const chunk = (i2: number, j2: number, k2: number): boolean => {
        const base = o.slice(i, i2), x = a.slice(j, j2), y = b.slice(k, k2);
        if (same(x, base))
            result.push(...y);
        else if (same(y, base) || same(x, y))
            result.push(...x);
        else
            return false;
        return true;
    };
    for (let line = 0; line < o.length; line++) {
        const ja = inA.get(line), kb = inB.get(line);
        if (ja === undefined || kb === undefined || ja < j || kb < k)
            continue;
        if (!chunk(line, ja, kb))
            return null;
        result.push(o[line]!);
        i = line + 1;
        j = ja + 1;
        k = kb + 1;
    }
    return chunk(o.length, a.length, b.length) ? result.join('\n') : null;
}
