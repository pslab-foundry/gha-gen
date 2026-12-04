/** Stable topological order, with unknown dependency and cycle diagnostics. */
export function topologicalOrder<T>(items: readonly T[], id: (item: T) => string, needs: (item: T) => readonly string[]): T[] {
    const byId = new Map<string, T>();
    for (const item of items) {
        const key = id(item);
        if (byId.has(key))
            throw new Error(`Duplicate id: ${key}`);
        byId.set(key, item);
    }
    const visiting = new Set<string>();
    const visited = new Set<string>();
    const result: T[] = [];
    const visit = (key: string): void => {
        if (visited.has(key))
            return;
        if (visiting.has(key))
            throw new Error(`Dependency cycle at ${key}`);
        const item = byId.get(key);
        if (item === undefined)
            throw new Error(`Missing dependency: ${key}`);
        visiting.add(key);
        for (const dependency of [...needs(item)].sort())
            visit(dependency);
        visiting.delete(key);
        visited.add(key);
        result.push(item);
    };
    for (const key of [...byId.keys()].sort())
        visit(key);
    return result;
}
