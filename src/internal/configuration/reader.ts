import { parseDocument } from 'yaml';
import type { Configuration } from '../../api/configuration.js';
/** Candidate configuration files, in discovery order. */
export const configurationFiles = ['gha.config.yaml', 'gha.config.yml', 'gha.config.json'] as const;
/**
 * Parse configuration text; the format follows the file extension.
 * YAML uses the 1.2 core schema: no implicit yes/no booleans, no custom tags, unique keys, one document.
 * The result is structurally unvalidated; `compile` validates it.
 */
export function parseConfiguration(text: string, source: string): Configuration {
    let value: unknown;
    if (/\.json$/i.test(source)) {
        try {
            value = JSON.parse(text);
        }
        catch (e) {
            throw new Error(`${source}: invalid JSON: ${(e as Error).message}`, { cause: e });
        }
    }
    else if (/\.ya?ml$/i.test(source)) {
        const doc = parseDocument(text, { version: '1.2', schema: 'core', uniqueKeys: true, strict: true, prettyErrors: false });
        const problem = doc.errors[0] ?? doc.warnings[0];
        if (problem)
            throw new Error(`${source}: invalid YAML: ${problem.message}`);
        try {
            value = doc.toJS({ maxAliasCount: 50 });
        }
        catch (e) {
            throw new Error(`${source}: invalid YAML: ${(e as Error).message}`, { cause: e });
        }
    }
    else
        throw new Error(`${source}: unsupported configuration extension; use .yaml, .yml or .json`);
    if (typeof value !== 'object' || value === null || Array.isArray(value))
        throw new Error(`${source}: configuration must be a mapping (object)`);
    return value as Configuration;
}
