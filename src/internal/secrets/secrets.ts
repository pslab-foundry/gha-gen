import { parse } from 'yaml';
/** Where a workflow job reads a secret; `environment` is the job's deployment environment, if any. */
export interface SecretUse {
    readonly workflow: string;
    readonly job: string;
    readonly environment?: string;
}
const name = /^[A-Za-z_][A-Za-z0-9_]*$/;
/** Secrets referenced in `${{ }}` expressions of each job, except the token GitHub provides. */
export function referencedSecrets(workflows: Readonly<Record<string, string>>): Map<string, SecretUse[]> {
    const result = new Map<string, SecretUse[]>();
    for (const [workflow, text] of Object.entries(workflows).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) {
        const jobs = (parse(text) as { jobs?: Record<string, { environment?: unknown } | null> } | null)?.jobs ?? {};
        for (const [job, body] of Object.entries(jobs)) {
            // A job calling a reusable workflow only forwards secrets; the called jobs' own scopes decide where they must be set.
            if (typeof (body as { uses?: unknown } | null)?.uses === 'string')
                continue;
            const raw = body?.environment;
            const environment = typeof raw === 'string' ? raw : typeof raw === 'object' && raw !== null && typeof (raw as { name?: unknown }).name === 'string' ? (raw as { name: string }).name : undefined;
            const names = new Set<string>();
            for (const [, expression] of JSON.stringify(body).matchAll(/\$\{\{([\s\S]*?)\}\}/g))
                for (const [, secret] of expression!.matchAll(/\bsecrets\.([A-Za-z_][A-Za-z0-9_]*)/g))
                    if (secret !== 'GITHUB_TOKEN')
                        names.add(secret!);
            for (const secret of names)
                result.set(secret, [...result.get(secret) ?? [], { workflow, job, ...(environment && !environment.includes('${{') ? { environment } : {}) }]);
        }
    }
    return new Map([...result].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
}
/**
 * Parse a dotenv file: `NAME=value` lines with optional `export`, `#` comments, single-quoted literal and
 * double-quoted escaped values (both may span lines). Errors name the line, never the value.
 */
export function parseEnvFile(text: string): Map<string, string> {
    const result = new Map<string, string>();
    const lines = text.replaceAll('\r\n', '\n').split('\n');
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i]!.trim();
        if (!line || line.startsWith('#'))
            continue;
        const match = /^(?:export\s+)?([^=\s]+)\s*=\s*(.*)$/.exec(line);
        if (!match || !name.test(match[1]!))
            throw new Error(`Invalid env file line ${i + 1}`);
        let value = match[2]!;
        const quote = value[0];
        if (quote === '"' || quote === "'") {
            const start = i;
            let body = value.slice(1);
            const closing = quote === '"' ? /(?<!\\)(?:\\\\)*"/ : /'/;
            while (!closing.test(body)) {
                if (++i >= lines.length)
                    throw new Error(`Unterminated quoted value starting at env file line ${start + 1}`);
                body += '\n' + lines[i]!;
            }
            const end = body.search(closing) + (closing.exec(body)![0].length - 1);
            value = body.slice(0, end);
            if (quote === '"')
                value = value.replace(/\\([\\"nrt])/g, (_, c: string) => ({ n: '\n', r: '\r', t: '\t' } as Record<string, string>)[c] ?? c);
        }
        else
            value = value.replace(/\s+#.*$/, '').trim();
        result.set(match[1]!, value);
    }
    return result;
}
const describe = (uses: readonly SecretUse[]): string => uses.map(u => `${u.workflow} ${u.job}${u.environment ? ` (environment ${u.environment})` : ''}`).join(', ');
/** Append an empty entry, with a comment on where it is used, for each secret the file lacks; keep everything else. */
export function stubEnvFile(existing: string | null, secrets: ReadonlyMap<string, readonly SecretUse[]>): string {
    const present = existing === null ? new Map<string, string>() : parseEnvFile(existing);
    let text = existing ?? '# Secrets of the GitHub Actions workflows; upload them with `gha-gen secrets --set`. Never commit this file.\n';
    if (text && !text.endsWith('\n'))
        text += '\n';
    for (const [secret, uses] of secrets)
        if (!present.has(secret))
            text += `# Used by ${describe(uses)}\n${secret}=\n`;
    return text;
}
export { describe as describeUses };
