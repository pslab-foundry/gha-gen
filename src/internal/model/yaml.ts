/** Emit a conservative YAML 1.2 subset: quote every string and mapping key. */
export function emitYaml(value: unknown): string {
    const active = new Set<object>();
    function lines(input: unknown, indent: number): string[] {
        const prefix = ' '.repeat(indent);
        if (input === null || typeof input === 'string' || typeof input === 'boolean' || (typeof input === 'number' && Number.isFinite(input))) {
            return [prefix + JSON.stringify(input)];
        }
        if (typeof input !== 'object' || input === null)
            throw new Error('Non-serializable YAML value');
        if (active.has(input))
            throw new Error('Cyclic YAML value');
        active.add(input);
        const array = Array.isArray(input);
        if (!array && Object.getPrototypeOf(input) !== Object.prototype && Object.getPrototypeOf(input) !== null)
            throw new Error('Expected plain YAML mapping');
        const entries = array ? input.map((v: unknown) => ['-', v] as const) : Object.entries(input).filter(([, v]) => v !== undefined).map(([k, v]) => [JSON.stringify(k) + ':', v] as const);
        const result: string[] = [];
        if (!entries.length)
            result.push(prefix + (array ? '[]' : '{}'));
        for (const [key, child] of entries) {
            if (typeof child === 'string' && child.includes('\n') && !/[\r\x00-\x08\x0b-\x1f\x7f]/.test(child) && !child.endsWith('\n\n')) {
                const trailing = child.endsWith('\n');
                result.push(prefix + key + ' |2' + (trailing ? '' : '-'));
                const body = trailing ? child.slice(0, -1) : child;
                result.push(...body.split('\n').map(line => ' '.repeat(indent + 2) + line));
                continue;
            }
            const children = lines(child, indent + 2);
            const scalar = child === null || typeof child !== 'object' || children[0]?.trim() === '{}' || children[0]?.trim() === '[]';
            if (scalar)
                result.push(prefix + key + ' ' + children[0]?.trimStart());
            else
                result.push(prefix + key, ...children);
        }
        active.delete(input);
        return result;
    }
    return lines(value, 0).join('\n') + '\n';
}
