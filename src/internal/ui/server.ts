import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { readFileSync, writeFileSync } from 'node:fs';
import { isIP } from 'node:net';
import { basename } from 'node:path';
import { parseDocument } from 'yaml';
import { compile } from '../compiler/compile.js';
import { parseConfiguration } from '../configuration/reader.js';
import { requireReleaseNode } from '../reconciliation/discovery.js';
import { generateFiles } from '../reconciliation/files.js';
import { applyChanges, reconcile } from '../reconciliation/manager.js';
import { detailLevels, mermaid, parallelism } from '../graph/mermaid.js';
import type { Configuration } from '../../api/configuration.js';
import { page } from './page.js';

type Key = string | number;
interface RenderRequest {
    readonly yaml: string;
    readonly detail?: string;
    /** Blocks opened or closed by a click. */
    readonly expand?: readonly string[];
    /** A what-if edit: the value at a key path of the configuration, or its removal, falling back to the default. */
    readonly set?: { readonly path: readonly Key[]; readonly value?: unknown; readonly delete?: boolean };
}
/** The configuration schema: the form offers its keys, set or not, with their defaults. */
const schema = JSON.parse(readFileSync(new URL('../../../schemas/config.schema.json', import.meta.url), 'utf8')) as { properties: { execution: { properties: { strategy: { enum: string[]; default: string } } } } };
const strategy = schema.properties.execution.properties.strategy;
/** How parallel the CI run would be under each execution strategy. */
const compare = (config: Configuration): Record<string, unknown> => Object.fromEntries(strategy.enum.map((s): [string, unknown] => {
    try {
        return [s, parallelism(compile({ ...config, execution: { ...config.execution, strategy: s as never } }))];
    }
    catch (e) {
        return [s, { error: (e as Error).message }];
    }
}));
/** Apply an edit to the configuration text, keeping its comments and layout, then compile and draw it. */
function render(request: RenderRequest): Record<string, unknown> {
    let yaml = text(request.yaml);
    if (request.set) {
        const doc = parseDocument(yaml, { version: '1.2', schema: 'core' });
        if (request.set.delete)
            doc.deleteIn(request.set.path);
        else
            doc.setIn(request.set.path, request.set.value);
        yaml = doc.toString();
    }
    try {
        const config = parseConfiguration(yaml, 'gha.config.yaml');
        const compilation = compile(config);
        const graph = mermaid(compilation, detailLevels(request.detail), new Set(Array.isArray(request.expand) ? request.expand.map(String) : []));
        return { yaml, config, mermaid: graph.text, details: graph.details, expandable: graph.expandable, scripts: compilation.scripts, stats: parallelism(compilation), compare: compare(config), strategy: config.execution?.strategy ?? strategy.default };
    }
    catch (e) {
        return { yaml, error: (e as Error).message };
    }
}
/** A request field that must be text: requests come from the browser, so their shape is checked, not assumed. */
function text(value: unknown): string {
    if (typeof value !== 'string')
        throw new Error('Expected the configuration text');
    return value;
}
/** The page's compiled modules, by path: nothing else of the package is served. */
const modules = new Map(['ui/client.js', 'ui/logic.js', 'graph/levels.js'].map(m => [`/${m}`, readFileSync(new URL(`../${m}`, import.meta.url), 'utf8')]));
/** Host as written in URLs: IPv6 addresses in brackets. */
const name = (host: string): string => host.includes(':') ? `[${host}]` : host;
/** The host name of a Host header, without port or IPv6 brackets. */
const hostOf = (header: string): string => header.replace(/:\d+$/, '').replace(/^\[(.*)\]$/, '$1');
const body = async (req: IncomingMessage): Promise<unknown> => {
    // Decoded as a stream, so that a character split across chunks survives.
    req.setEncoding('utf8');
    let text = '';
    for await (const chunk of req) {
        text += String(chunk);
        if (text.length > 1 << 20)
            throw new Error('Request too large');
    }
    return JSON.parse(text);
};
function send(res: ServerResponse, status: number, value: unknown, type = 'application/json'): void {
    res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' });
    res.end(type === 'application/json' ? JSON.stringify(value) : String(value));
}
/**
 * Serve the graph explorer on `host` (loopback by default). Saving writes the configuration (in its own format) unless
 * told not to, and, if asked, regenerates the managed files from it; conflicting edits are refused, never overwritten.
 */
export function serveUi(root: string, configPath: string, host: string, port: number, onListening: (url: string) => void): void {
    const loopback = ['127.0.0.1', 'localhost', '::1'].includes(host);
    const server = createServer((req, res) => {
        const address = server.address();
        const own = typeof address === 'object' && address ? ['127.0.0.1', 'localhost', '[::1]', name(host)].map(h => `${h}:${address.port}`) : [];
        // Off loopback, it answers to addresses and to the name it was given (SSH tunnels reach it as localhost). A
        // DNS-rebinding page can only send a host name of its own, so other names are refused there too.
        const named = hostOf(req.headers.host ?? '');
        const trusted = loopback ? own.includes(req.headers.host ?? '') : isIP(named) > 0 || named === 'localhost' || named === host;
        // Only this page may call the API: other sites can neither name this host (DNS rebinding) nor post JSON without a preflight.
        if (!trusted || (req.method === 'POST' && !(req.headers['content-type'] ?? '').startsWith('application/json'))) { send(res, 403, { error: 'Forbidden' }); return; }
        // A base to parse the path with, never fetched.
        const route = `${req.method} ${new URL(req.url ?? '/', 'http://x').pathname}`; // eslint-disable-line sonarjs/no-clear-text-protocols
        if (route === 'GET /') { send(res, 200, page, 'text/html; charset=utf-8'); return; }
        const module = req.method === 'GET' ? modules.get(route.slice(4)) : undefined;
        if (module !== undefined) { send(res, 200, module, 'text/javascript; charset=utf-8'); return; }
        if (route === 'GET /api/state') { send(res, 200, { yaml: readFileSync(configPath, 'utf8'), path: basename(configPath), schema }); return; }
        if (route !== 'POST /api/render' && route !== 'POST /api/save') { send(res, 404, { error: 'Not found' }); return; }
        body(req).then(input => {
            const request = input as RenderRequest & { generate?: boolean; config?: boolean };
            const write = request.config !== false;
            if (route === 'POST /api/render') { send(res, 200, render(request)); return; }
            const config = parseConfiguration(text(request.yaml), 'gha.config.yaml');
            compile(config);
            if (request.generate)
                requireReleaseNode(root, config);
            const files = request.generate ? generateFiles(config) : undefined;
            const plan = files && reconcile(root, files);
            if (plan?.conflicts.length)
                throw new Error(`Not regenerated: your edits to ${plan.conflicts.join(', ')} conflict; run gha-gen generate to resolve them`);
            if (write)
                writeFileSync(configPath, /\.json$/i.test(configPath) ? JSON.stringify(config, null, 2) + '\n' : text(request.yaml));
            if (plan)
                applyChanges(plan);
            const changed = plan?.changes.filter(c => c.kind !== 'unchanged').map(c => `${c.kind} ${c.path}`) ?? [];
            send(res, 200, { ...write ? { saved: basename(configPath) } : {}, changed });
        }).catch((e: unknown) => { send(res, 400, { error: e instanceof Error ? e.message : String(e) }); });
    });
    server.listen(port, host, () => {
        const address = server.address();
        onListening(`http://${name(host)}:${typeof address === 'object' && address ? address.port : port}/`);
    });
}
