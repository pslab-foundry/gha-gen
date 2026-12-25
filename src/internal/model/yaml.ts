import { Document } from 'yaml';
/**
 * Emit deterministic, idiomatic block YAML.
 * Strings are quoted whenever a YAML 1.1 or 1.2 parser could read them as another type,
 * multiline strings use literal blocks, and repeated objects are never emitted as anchors/aliases.
 * `decorate` may add comments.
 */
export function emitYaml(value: unknown, decorate?: (doc: Document) => void): string {
    check(value, new Set());
    const doc = new Document(value, { version: '1.1', aliasDuplicateObjects: false });
    decorate?.(doc);
    return doc.toString({ lineWidth: 0, minContentWidth: 0, blockQuote: 'literal', indentSeq: true });
}
function check(input: unknown, active: Set<object>): void {
    if (input === null || typeof input === 'string' || typeof input === 'boolean' || (typeof input === 'number' && Number.isFinite(input)))
        return;
    if (typeof input !== 'object')
        throw new Error('Non-serializable YAML value');
    if (active.has(input))
        throw new Error('Cyclic YAML value');
    if (!Array.isArray(input) && Object.getPrototypeOf(input) !== Object.prototype && Object.getPrototypeOf(input) !== null)
        throw new Error('Expected plain YAML mapping');
    active.add(input);
    for (const child of Object.values(input))
        if (child !== undefined)
            check(child, active);
    active.delete(input);
}
