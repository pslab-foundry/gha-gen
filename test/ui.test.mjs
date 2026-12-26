import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { request } from 'node:http';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
const config = '# my comment\nschemaVersion: 1\nprofile: generic\noptions:\n  commands: [echo hello]\n';

async function start(t, ...args) {
  const root = mkdtempSync(join(tmpdir(), 'gha-gen-ui-'));
  writeFileSync(join(root, 'gha.config.yaml'), config);
  const child = spawn(process.execPath, [cli, 'ui', '--root', root, '--port', '0', ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
  t.after(() => { child.kill(); rmSync(root, { recursive: true, force: true }); });
  const url = await new Promise((resolve, reject) => {
    let out = '';
    child.stdout.on('data', d => { out += d; const m = out.match(/http:\/\/[^/\s]+\//); if (m) resolve(m[0]); });
    child.on('exit', code => reject(new Error(`ui exited with ${code}`)));
  });
  const post = (path, body, headers = {}) => fetch(new URL(path, url), { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  return { root, url, post };
}

test('ui serves a page and the current configuration', async t => {
  const { url } = await start(t);
  const page = await fetch(url);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /<script type="module" src="ui\/client\.js"><\/script>/);
  const client = await fetch(new URL('ui/client.js', url));
  assert.equal(client.status, 200);
  assert.match(client.headers.get('content-type'), /^text\/javascript/);
  assert.match(await client.text(), /mermaid[\s\S]*from '\.\/logic\.js'|from '\.\/logic\.js'[\s\S]*mermaid/);
  for (const module of ['ui/logic.js', 'graph/levels.js']) assert.equal((await fetch(new URL(module, url))).status, 200, module);
  for (const other of ['ui/server.js', 'cli.js', 'ui/client.js.map', '../package.json']) assert.equal((await fetch(new URL(other, url))).status, 404, other);
  const state = await (await fetch(new URL('api/state', url))).json();
  assert.equal(state.yaml, config);
  assert.equal(state.path, 'gha.config.yaml');
});

test('ui renders what-if changes without touching the repository, keeping comments', async t => {
  const { root, post } = await start(t);
  const r = await (await post('api/render', { yaml: config, detail: 'physical,+steps', set: { path: ['options', 'commands', 0], value: 'echo changed' } })).json();
  assert.equal(r.error, undefined);
  assert.match(r.yaml, /# my comment/);
  assert.match(r.yaml, /echo changed/);
  assert.deepEqual(r.config.options.commands, ['echo changed']);
  assert.match(r.mermaid, /^flowchart LR/);
  assert.ok(Object.keys(r.details).some(k => k.startsWith('job_ci__')), 'node details for exploration');
  assert.ok(r.expandable.length, 'blocks that open on click');
  const opened = await (await post('api/render', { yaml: config, detail: 'logical', expand: [r.expandable.find(k => k.startsWith('wf_ci__'))] })).json();
  assert.ok(Object.keys(opened.details).some(k => k.startsWith('job_ci__')), 'opening a stage shows its jobs');
  assert.equal(readFileSync(join(root, 'gha.config.yaml'), 'utf8'), config);
  const broken = await (await post('api/render', { yaml: 'schemaVersion: 2\n' })).json();
  assert.match(broken.error, /schemaVersion/);
});

test('ui saves the configuration and optionally regenerates the workflows', async t => {
  const { root, post } = await start(t);
  const changed = config.replace('echo hello', 'echo saved');
  const saved = await post('api/save', { yaml: changed, generate: false });
  assert.equal(saved.status, 200, await saved.clone().text());
  assert.equal(readFileSync(join(root, 'gha.config.yaml'), 'utf8'), changed);
  assert.equal(existsSync(join(root, '.github/workflows/ci.yml')), false);
  assert.equal((await post('api/save', { yaml: changed, generate: true })).status, 200);
  assert.match(readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8'), /echo saved/);
  assert.equal((await post('api/save', { yaml: 'schemaVersion: 2\n', generate: false })).status, 400);
  assert.equal(readFileSync(join(root, 'gha.config.yaml'), 'utf8'), changed, 'invalid configurations are not saved');
});

test('ui regenerates the workflows from the edited configuration without saving it', async t => {
  const { root, post } = await start(t);
  const r = await post('api/save', { yaml: config.replace('echo hello', 'echo what-if'), config: false, generate: true });
  assert.equal(r.status, 200, await r.clone().text());
  assert.equal((await r.json()).saved, undefined);
  assert.equal(readFileSync(join(root, 'gha.config.yaml'), 'utf8'), config);
  assert.match(readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8'), /echo what-if/);
});

test('ui offers the configuration schema, so that unset keys show with their defaults, and unsets keys', async t => {
  const { url, post } = await start(t);
  const { schema } = await (await fetch(new URL('api/state', url))).json();
  assert.equal(schema.properties.execution.properties.strategy.default, 'by-runtime');
  assert.equal(schema.properties.mergeQueue.default, false);
  assert.deepEqual(schema.properties.branches.properties.stable.default, ['master', 'main']);
  const r = await (await post('api/render', { yaml: config + 'mergeQueue: true\n', set: { path: ['mergeQueue'], delete: true } })).json();
  assert.equal(r.error, undefined);
  assert.equal(r.config.mergeQueue, undefined);
  assert.match(r.yaml, /# my comment/);
});

test('ui compares execution strategies by their jobs, runners, waves and widest wave', async t => {
  const { post } = await start(t);
  const yaml = readFileSync(new URL('../examples/matrix.yaml', import.meta.url), 'utf8');
  const r = await (await post('api/render', { yaml })).json();
  assert.equal(r.error, undefined);
  assert.deepEqual(Object.keys(r.compare), ['parallel', 'by-runtime', 'compact', 'matrix']);
  assert.deepEqual(r.stats, r.compare.matrix, 'the configured strategy');
  for (const s of Object.values(r.compare)) for (const k of ['jobs', 'runners', 'waves', 'widest']) assert.equal(typeof s[k], 'number', JSON.stringify(s));
  assert.ok(r.compare.matrix.jobs < r.compare.parallel.jobs, 'matrix jobs gather cells');
  assert.equal(r.compare.matrix.runners, r.compare.parallel.runners, 'but run as many runners');
  assert.equal(r.compare.matrix.waves, 3);
});

test('ui sends the scripts that steps run, by the path they run them by', async t => {
  const { post } = await start(t);
  const r = await (await post('api/render', { yaml: readFileSync(new URL('../examples/matrix.yaml', import.meta.url), 'utf8') })).json();
  const used = new Set(Object.values(r.details).flatMap(yaml => yaml.match(/\.github\/scripts\/gha-gen\/[\w.-]+\.sh/g) ?? []));
  assert.ok(used.has('.github/scripts/gha-gen/report-task.sh'));
  for (const path of used) assert.equal(typeof r.scripts[path], 'string', path);
  assert.match(r.scripts['.github/scripts/gha-gen/report-task.sh'], /GITHUB_STEP_SUMMARY|RUNNER_TEMP/);
});

test('ui counts no runner for reusable-workflow calls, only for the jobs they call', async t => {
  const { post } = await start(t);
  const r = await (await post('api/render', { yaml: readFileSync(new URL('../gha.config.yaml', import.meta.url), 'utf8') })).json();
  assert.equal(r.error, undefined);
  const calls = Object.entries(r.details).filter(([id, yaml]) => id.startsWith('job_ci__') && /^uses: \.\/\.github\/workflows\//m.test(yaml)).length;
  assert.ok(calls > 0);
  assert.equal(r.stats.runners, r.stats.jobs - calls);
});

test('ui decodes request bodies as UTF-8 even when a character spans two chunks', async t => {
  const { url } = await start(t);
  const body = Buffer.from(JSON.stringify({ yaml: config.replace('my comment', 'caffè') }));
  const cut = body.indexOf(Buffer.from('è')) + 1;
  const r = await new Promise((resolve, reject) => {
    const req = request(new URL('api/render', url), { method: 'POST', headers: { 'content-type': 'application/json' } }, res => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', d => { text += d; });
      res.on('end', () => { resolve(JSON.parse(text)); });
    }).on('error', reject);
    req.write(body.subarray(0, cut));
    setTimeout(() => req.end(body.subarray(cut)), 50);
  });
  assert.match(r.yaml, /# caffè/);
});

test('ui refuses cross-site requests', async t => {
  const { root, url, post } = await start(t);
  // A DNS-rebinding page reaches the port under its own host name.
  const rebound = await new Promise((resolve, reject) => request(new URL('api/state', url), { headers: { host: 'evil.example' } }, res => resolve(res.statusCode)).on('error', reject).end());
  assert.equal(rebound, 403);
  assert.equal((await post('api/save', { yaml: config.replace('hello', 'evil'), generate: false }, { 'content-type': 'text/plain' })).status, 403);
  assert.equal(readFileSync(join(root, 'gha.config.yaml'), 'utf8'), config);
});

const get = (url, host) => new Promise((resolve, reject) => request(url, { headers: { host } }, res => resolve(res.statusCode)).on('error', reject).end());

test('ui listens on another interface with --host, for use over ssh, answering to addresses but not to other host names', async t => {
  const { url } = await start(t, '--host', '0.0.0.0');
  const port = new URL(url).port, state = `http://127.0.0.1:${port}/api/state`;
  assert.match(url, /^http:\/\/0\.0\.0\.0:\d+\/$/);
  for (const host of [`192.168.1.20:${port}`, `[fe80::1]:${port}`, `localhost:${port}`]) assert.equal(await get(state, host), 200, host);
  assert.equal(await get(state, `build-box.example:${port}`), 403, 'a DNS-rebinding page names the server by its own host name');
  const named = await start(t, '--host', '127.0.0.1');
  assert.equal(await get(new URL('api/state', named.url), 'evil.example'), 403, 'loopback still refuses other host names');
});

test('regenerating requires the Node version of the external release to be declared, and otherwise writes nothing', async t => {
  const { root, post } = await start(t);
  const yaml = `${config}release: {provider: semantic-release}\n`;
  const rejected = await post('api/save', { yaml, generate: true });
  assert.equal(rejected.status, 400); assert.match((await rejected.json()).error, /package\.json/);
  assert.equal(readFileSync(join(root, 'gha.config.yaml'), 'utf8'), config); assert.equal(existsSync(join(root, '.github')), false);
  writeFileSync(join(root, 'package.json'), '{"engines": {"node": "26.15"}}');
  assert.equal((await post('api/save', { yaml, generate: true })).status, 200);
});
