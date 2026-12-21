import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { parseDocument } from 'yaml';
import { compile } from '../compiler/compile.js';
import { parseConfiguration } from '../configuration/reader.js';
import { generateFiles } from '../reconciliation/files.js';
import { applyChanges, reconcile } from '../reconciliation/manager.js';
import { detailLevels, mermaid } from '../graph/mermaid.js';
import { page } from './page.js';

type Key = string | number;
interface RenderRequest {
    readonly yaml: string;
    readonly detail?: string;
    /** Blocks opened or closed by a click. */
    readonly expand?: readonly string[];
    /** A what-if edit: the value at a key path of the configuration. */
    readonly set?: { readonly path: readonly Key[]; readonly value: unknown };
}
/** Apply an edit to the configuration text, keeping its comments and layout, then compile and draw it. */
function render(request: RenderRequest): Record<string, unknown> {
    let yaml = String(request.yaml);
    if (request.set) {
        const doc = parseDocument(yaml, { version: '1.2', schema: 'core' });
        doc.setIn(request.set.path, request.set.value);
        yaml = doc.toString();
    }
    try {
        const config = parseConfiguration(yaml, 'gha.config.yaml');
        const graph = mermaid(compile(config), detailLevels(request.detail), new Set(Array.isArray(request.expand) ? request.expand.map(String) : []));
        return { yaml, config, mermaid: graph.text, details: graph.details, expandable: graph.expandable };
    }
    catch (e) {
        return { yaml, error: (e as Error).message };
    }
}
/** Host as written in URLs: IPv6 addresses in brackets. */
const name = (host: string): string => host.includes(':') ? `[${host}]` : host;
const body = async (req: IncomingMessage): Promise<unknown> => {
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
 * Serve the graph explorer on `host` (loopback by default). Saving writes the configuration (in its own format) and, if
 * asked, regenerates the managed files; conflicting edits are refused, never overwritten.
 */
export function serveUi(root: string, configPath: string, host: string, port: number, onListening: (url: string) => void): void {
    const loopback = ['127.0.0.1', 'localhost', '::1'].includes(host);
    const server = createServer((req, res) => {
        const address = server.address();
        const own = typeof address === 'object' && address ? ['127.0.0.1', 'localhost', '[::1]', name(host)].map(h => `${h}:${address.port}`) : [];
        // Off loopback, any machine of the network reaches the server directly, so host names guard nothing.
        const trusted = !loopback || own.includes(req.headers.host ?? '');
        // Only this page may call the API: other sites can neither name this host (DNS rebinding) nor post JSON without a preflight.
        if (!trusted || (req.method === 'POST' && !(req.headers['content-type'] ?? '').startsWith('application/json')))
            return send(res, 403, { error: 'Forbidden' });
        const route = `${req.method} ${new URL(req.url ?? '/', 'http://x').pathname}`;
        if (route === 'GET /')
            return send(res, 200, page, 'text/html; charset=utf-8');
        if (route === 'GET /api/state')
            return send(res, 200, { yaml: readFileSync(configPath, 'utf8'), path: basename(configPath) });
        if (route !== 'POST /api/render' && route !== 'POST /api/save')
            return send(res, 404, { error: 'Not found' });
        body(req).then(input => {
            const request = input as RenderRequest & { generate?: boolean };
            if (route === 'POST /api/render')
                return send(res, 200, render(request));
            const config = parseConfiguration(String(request.yaml), 'gha.config.yaml');
            compile(config);
            const files = request.generate ? generateFiles(config) : undefined;
            const plan = files && reconcile(root, files);
            if (plan?.conflicts.length)
                throw new Error(`Not regenerated: your edits to ${plan.conflicts.join(', ')} conflict; run gha-gen generate to resolve them`);
            writeFileSync(configPath, /\.json$/i.test(configPath) ? JSON.stringify(config, null, 2) + '\n' : String(request.yaml));
            if (plan)
                applyChanges(plan);
            const changed = plan?.changes.filter(c => c.kind !== 'unchanged').map(c => `${c.kind} ${c.path}`) ?? [];
            send(res, 200, { saved: basename(configPath), changed });
        }).catch((e: unknown) => send(res, 400, { error: e instanceof Error ? e.message : String(e) }));
    });
    server.listen(port, host, () => {
        const address = server.address();
        onListening(`http://${name(host)}:${typeof address === 'object' && address ? address.port : port}/`);
    });
}
