// A small, deliberately strict GitHub Actions simulator for testing generated workflows.
//
// It parses workflow YAML, evaluates GitHub expressions, schedules jobs by `needs`, applies job and step
// conditions (including the implicit `success()`), runs `run:` steps with bash in a scratch workspace,
// honours GITHUB_OUTPUT/GITHUB_ENV/GITHUB_STEP_SUMMARY, and emulates actions through handlers.
// Unsupported workflow features and actions without a handler fail loudly instead of passing silently.
//
// Model limits (documented, not hidden): no matrices, services, containers, cancellation or concurrency;
// jobs run sequentially in dependency order; every runner label executes on the local machine.
import { parse } from 'yaml';
import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, globSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative } from 'node:path';

// ---------------------------------------------------------------- expressions

function tokenize(source) {
  const tokens = [];
  let i = 0;
  while (i < source.length) {
    const rest = source.slice(i);
    let m;
    /* eslint-disable sonarjs/no-nested-assignment -- a tokenizer tries each pattern in turn */
    if ((m = /^\s+/.exec(rest))) { i += m[0].length; continue; }
    if ((m = /^'((?:[^']|'')*)'/.exec(rest))) tokens.push({ t: 'str', v: m[1].replaceAll("''", "'") });
    else if ((m = /^(?:0x[0-9a-f]+|-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)/i.exec(rest))) tokens.push({ t: 'num', v: Number(m[0]) });
    else if ((m = /^[A-Za-z_][A-Za-z0-9_-]*/.exec(rest))) tokens.push({ t: 'id', v: m[0] });
    else if ((m = /^(?:==|!=|<=|>=|&&|\|\||[<>!()[\].,])/.exec(rest))) tokens.push({ t: 'op', v: m[0] });
    /* eslint-enable sonarjs/no-nested-assignment */
    else throw new Error(`Invalid expression at "${rest}" in: ${source}`);
    i += m[0].length;
  }
  return tokens;
}

function parseExpression(source) {
  const tokens = tokenize(source);
  let pos = 0;
  const peek = v => tokens[pos]?.t === 'op' && tokens[pos].v === v;
  const consume = v => {
    if (!peek(v)) throw new Error(`Invalid expression: expected ${v} in: ${source}`);
    pos++;
  };
  const binary = (next, ops) => () => {
    let left = next();
    while (ops.some(peek)) { const op = tokens[pos++].v; const right = next(); const l = left; left = { op, l, r: right }; }
    return left;
  };
  const primary = () => {
    const tok = tokens[pos++];
    if (!tok) throw new Error(`Invalid expression: unexpected end in: ${source}`);
    if (tok.t === 'num' || tok.t === 'str') return { lit: tok.v };
    if (tok.t === 'op' && tok.v === '(') { const e = or(); consume(')'); return e; }
    if (tok.t !== 'id') throw new Error(`Invalid expression: unexpected ${tok.v} in: ${source}`);
    if (['true', 'false', 'null'].includes(tok.v)) return { lit: JSON.parse(tok.v) };
    if (peek('(')) {
      pos++;
      const args = [];
      if (!peek(')')) { args.push(or()); while (peek(',')) { pos++; args.push(or()); } }
      consume(')');
      return { call: tok.v.toLowerCase(), args };
    }
    return { ctx: tok.v };
  };
  const primaryPostfix = base => {
    let e = base;
    for (;;) {
      if (peek('.')) {
        pos++;
        const tok = tokens[pos++];
        if (tok?.t !== 'id') throw new Error(`Invalid expression: bad property in: ${source}`);
        e = { get: e, key: { lit: tok.v } };
      }
      else if (peek('[')) { pos++; const key = or(); consume(']'); e = { get: e, key }; }
      else return e;
    }
  };
  const unary = () => { if (peek('!')) { pos++; return { not: unary() }; } return primaryPostfix(primary()); };
  const cmp = binary(unary, ['<', '<=', '>', '>=']);
  const eq = binary(cmp, ['==', '!=']);
  const and = binary(eq, ['&&']);
  const or = binary(and, ['||']);
  const tree = or();
  if (pos !== tokens.length) throw new Error(`Invalid expression: trailing ${tokens[pos].v} in: ${source}`);
  return tree;
}

const kind = v => (v === null || v === undefined ? 'null' : Array.isArray(v) ? 'array' : typeof v);
const truthy = v => !(v === false || v === 0 || v === '' || v === null || v === undefined || Number.isNaN(v));
const toNumber = v => { const k = kind(v); return k === 'null' ? 0 : k === 'boolean' ? Number(v) : k === 'number' ? v : k === 'string' ? (v.trim() === '' ? 0 : Number(v)) : NaN; };
function equals(a, b) {
  const ka = kind(a), kb = kind(b);
  if (ka === kb) return ka === 'string' ? a.toLowerCase() === b.toLowerCase() : ka === 'null' ? true : a === b;
  return toNumber(a) === toNumber(b);
}
function compare(a, b) {
  if (kind(a) === 'string' && kind(b) === 'string') { const x = a.toLowerCase(), y = b.toLowerCase(); return x < y ? -1 : x > y ? 1 : 0; }
  const x = toNumber(a), y = toNumber(b);
  return Number.isNaN(x) || Number.isNaN(y) ? NaN : x - y;
}
export const toText = v => (v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v, null, 2) : String(v));
function property(object, key) {
  if (object === null || typeof object !== 'object') return null;
  if (Object.hasOwn(object, key)) return object[key];
  const found = Object.keys(object).find(k => k.toLowerCase() === String(key).toLowerCase());
  return found === undefined ? null : object[found];
}

const functions = {
  contains: (s, item) => (Array.isArray(s) ? s.some(x => equals(x, item)) : toText(s).toLowerCase().includes(toText(item).toLowerCase())),
  startswith: (s, p) => toText(s).toLowerCase().startsWith(toText(p).toLowerCase()),
  endswith: (s, p) => toText(s).toLowerCase().endsWith(toText(p).toLowerCase()),
  format: (f, ...args) => toText(f).replace(/\{(\d+)\}/g, (_, n) => toText(args[Number(n)])),
  join: (a, sep = ',') => (Array.isArray(a) ? a.map(toText).join(toText(sep)) : toText(a)),
  tojson: v => JSON.stringify(v ?? null, null, 2),
  fromjson: s => JSON.parse(toText(s)),
  hashfiles: () => '',
};
const statusFunctions = ['success', 'failure', 'always', 'cancelled'];

function run(e, ctx) {
  if ('lit' in e) return e.lit;
  if ('ctx' in e) return property(ctx, e.ctx);
  if ('get' in e) return property(run(e.get, ctx), toText(run(e.key, ctx)));
  if ('not' in e) return !truthy(run(e.not, ctx));
  if ('call' in e) {
    if (statusFunctions.includes(e.call)) {
      if (e.args.length) throw new Error(`Invalid expression: ${e.call}() takes no arguments`);
      const status = ctx.__status;
      if (!status) throw new Error(`Status function ${e.call}() is not available here`);
      return status[e.call]();
    }
    const f = functions[e.call];
    if (!f) throw new Error(`Unknown expression function: ${e.call}`);
    return f(...e.args.map(a => run(a, ctx)));
  }
  if (e.op === '&&') { const l = run(e.l, ctx); return truthy(l) ? run(e.r, ctx) : l; }
  if (e.op === '||') { const l = run(e.l, ctx); return truthy(l) ? l : run(e.r, ctx); }
  const l = run(e.l, ctx), r = run(e.r, ctx);
  switch (e.op) {
    case '==': return equals(l, r);
    case '!=': return !equals(l, r);
    case '<': return compare(l, r) < 0;
    case '<=': return compare(l, r) <= 0;
    case '>': return compare(l, r) > 0;
    case '>=': return compare(l, r) >= 0;
  }
  throw new Error(`Invalid expression node ${JSON.stringify(e)}`);
}

const usesStatus = tree => JSON.stringify(tree).match(/"call":"(success|failure|always|cancelled)"/) !== null;
export const evaluate = (source, ctx) => run(parseExpression(source), ctx);
export const interpolate = (text, ctx) => String(text).replace(/\$\{\{([\s\S]*?)\}\}/g, (_, e) => toText(evaluate(e, ctx)));

/** Evaluate a job/step `if`, applying GitHub's implicit `success() &&` when no status function is used. */
export function condition(source, ctx) {
  if (source === undefined || source === null || source === '') return truthy(ctx.__status.success());
  let text = String(source).trim();
  const whole = /^\$\{\{([\s\S]*)\}\}$/.exec(text);
  if (whole && !whole[1].includes('${{')) text = whole[1];
  else if (text.includes('${{')) text = `'${interpolate(text, ctx).replaceAll("'", "''")}'`;
  const tree = parseExpression(text);
  const result = run(tree, ctx);
  return usesStatus(tree) ? truthy(result) : truthy(ctx.__status.success()) && truthy(result);
}

// ---------------------------------------------------------------- execution

const unsupportedJobKeys = ['services', 'container'];
/** A matrix job's cells: the job with `${{ matrix.KEY }}` replaced by each `include` entry's values. */
const cellsOf = job => job.strategy.matrix.include.map(cell => { const { strategy, ...rest } = job; return JSON.parse(JSON.stringify(rest).replace(/\$\{\{ matrix\.([\w-]+) \}\}/g, (m, k) => cell[k] ?? m)); });

function readKeyValueFile(file) {
  const result = {};
  if (!existsSync(file)) return result;
  const lines = readFileSync(file, 'utf8').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    const heredoc = /^([^=<]+)<<(.+)$/.exec(line);
    if (heredoc) {
      const body = [];
      // The heredoc body consumes the lines up to its delimiter.
      for (i++; i < lines.length && lines[i] !== heredoc[2]; i++) body.push(lines[i]); // eslint-disable-line sonarjs/updated-loop-counter
      if (i >= lines.length) throw new Error(`Unterminated heredoc ${heredoc[2]} in ${file}`);
      result[heredoc[1]] = body.join('\n');
    }
    else {
      const eq = line.indexOf('=');
      if (eq < 1) throw new Error(`Invalid line in ${file}: ${line}`);
      result[line.slice(0, eq)] = line.slice(eq + 1);
    }
  }
  return result;
}

function bash(script, { cwd, env, strict = true }) {
  const file = join(env.RUNNER_TEMP, `step-${Math.random().toString(36).slice(2)}.sh`);
  writeFileSync(file, script);
  const args = strict ? ['--noprofile', '--norc', '-eo', 'pipefail', file] : ['-e', file];
  const r = spawnSync('bash', args, { cwd, env, encoding: 'utf8' });
  if (r.error) throw r.error;
  return { status: r.status ?? 1, log: (r.stdout ?? '') + (r.stderr ?? '') };
}

const posix = p => p.replaceAll('\\', '/');
function patternRoot(patterns) {
  const prefixes = patterns.map(p => {
    const parts = p.split('/');
    const firstGlob = parts.findIndex(s => /[*?[{]/.test(s));
    return firstGlob === -1 ? parts.slice(0, -1) : parts.slice(0, firstGlob);
  });
  const common = [];
  for (let i = 0; prefixes.every(p => i < p.length && p[i] === prefixes[0][i]); i++) common.push(prefixes[0][i]);
  return common.join('/');
}

/** Built-in emulations for actions used by the generator. Tests may override any of them. */
export const builtinActions = {
  'actions/checkout': () => undefined,
  'actions/setup-java': () => undefined,
  'actions/setup-node': () => undefined,
  'actions/setup-python': () => undefined,
  'gradle/actions/setup-gradle': () => undefined,
  'astral-sh/setup-uv': () => undefined,
  'actions/deploy-pages': () => ({ outputs: { page_url: 'https://example.invalid/' } }),
  'actions/upload-pages-artifact': step => {
    const dir = join(step.workspace, step.with.path ?? '_site');
    if (!existsSync(dir) || !statSync(dir).isDirectory()) throw new Error(`Pages directory missing: ${step.with.path}`);
    step.artifacts[step.with.name ?? 'github-pages'] = [];
  },
  'actions/upload-artifact': step => {
    const name = step.with.name ?? 'artifact';
    if (Object.hasOwn(step.artifacts, name)) throw new Error(`Artifact ${name} already exists`);
    const patterns = String(step.with.path ?? '').split('\n').map(s => s.trim()).filter(Boolean);
    if (patterns.some(p => p.startsWith('!'))) throw new Error('Exclusion patterns are not simulated');
    // Forward slashes throughout, so pattern roots and stored names are the same on Windows.
    const absolute = p => posix(isAbsolute(p) ? p : join(step.workspace, p));
    const isDir = p => existsSync(p) && statSync(p).isDirectory();
    const files = new Set();
    for (const pattern of patterns)
      for (const match of globSync(absolute(pattern)).map(posix)) {
        if (isDir(match)) for (const inner of globSync('**/*', { cwd: match })) { if (statSync(join(match, inner)).isFile()) files.add(posix(join(match, inner))); }
        else files.add(match);
      }
    if (!files.size) {
      if ((step.with['if-no-files-found'] ?? 'warn') === 'error') throw new Error(`No files found for artifact ${name}`);
      return;
    }
    // A plain directory path uploads its contents; otherwise the least common ancestor of the patterns is the root.
    const root = patternRoot(patterns.map(p => absolute(p)).map(p => (!/[*?[{]/.test(p) && isDir(p) ? `${p.replace(/\/$/, '')}/*` : p)));
    const target = join(step.store, name);
    const stored = [...files].sort().map(f => posix(relative(root || '/', f)));
    for (const [k, file] of [...files].sort().entries()) {
      mkdirSync(dirname(join(target, stored[k])), { recursive: true });
      cpSync(file, join(target, stored[k]));
    }
    step.artifacts[name] = stored;
  },
  'actions/download-artifact': step => {
    const dest = step.with.path ? (isAbsolute(step.with.path) ? step.with.path : join(step.workspace, step.with.path)) : step.workspace;
    mkdirSync(dest, { recursive: true });
    const name = step.with.name;
    if (name) {
      if (!Object.hasOwn(step.artifacts, name)) throw new Error(`Artifact ${name} not found`);
      cpSync(join(step.store, name), dest, { recursive: true });
      return;
    }
    // By pattern (or all): merged into path, or one directory per artifact. No match downloads nothing.
    const pattern = new RegExp(`^${String(step.with.pattern ?? '*').split('*').map(p => p.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`);
    for (const artifact of Object.keys(step.artifacts).filter(a => pattern.test(a)).sort())
      cpSync(join(step.store, artifact), String(step.with['merge-multiple']) === 'true' ? dest : join(dest, artifact), { recursive: true });
  },
  'DanySK/build-check-deploy-gradle-action': step => {
    const cwd = join(step.workspace, step.with['working-directory'] ?? '.');
    const phases = [step.with['pre-build-command'], step.with['build-command'] ?? './gradlew build', step.with['check-command'] ?? './gradlew check'];
    if (String(step.with['should-deploy']) === 'true') phases.push(step.with['deploy-command']);
    const attempts = Number(step.with['retries-on-failure'] ?? 3);
    for (const phase of phases.filter(Boolean)) {
      let ok = false;
      for (let i = 0; i < attempts && !ok; i++) ok = step.exec(`set -e\n${phase}\n`, { cwd }).status === 0;
      if (!ok) return { outcome: 'failure' };
    }
  },
};

function topological(jobs) {
  const order = [], state = new Map();
  const visit = id => {
    if (state.get(id) === 'done') return;
    if (state.get(id) === 'active') throw new Error(`Job cycle at ${id}`);
    if (!Object.hasOwn(jobs, id)) throw new Error(`Unknown job ${id}`);
    state.set(id, 'active');
    for (const n of needsOf(jobs[id])) visit(n);
    state.set(id, 'done');
    order.push(id);
  };
  Object.keys(jobs).forEach(visit);
  return order;
}
const needsOf = job => (job.needs === undefined ? [] : Array.isArray(job.needs) ? job.needs : [job.needs]);

/**
 * Simulate a workflow for one event.
 * options: event, ref, sha, before, repository, secrets, files (workspace seed), commands (PATH stubs: name -> bash body),
 * actions (handlers: 'owner/repo[/path]' -> step => {outcome?, outputs?} | undefined), keep (retain scratch directory).
 */
const globToRegExp = pattern => {
  if (pattern.startsWith('!')) throw new Error(`Negated filter ${pattern} is not simulated`);
  const body = pattern.split('**').map(part => part.split('*').map(s => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[^/]*')).join('.*');
  return new RegExp(`^${body}$`);
};
/** Whether the workflow's `on` section selects this event and ref (branch/tag filters for push and pull_request). */
export function triggered(on, event, ref) {
  const triggers = typeof on === 'string' ? { [on]: {} } : Array.isArray(on) ? Object.fromEntries(on.map(e => [e, {}])) : on ?? {};
  if (!Object.hasOwn(triggers, event)) return false;
  const filters = triggers[event] ?? {};
  if (event !== 'push') return true; // pull_request filters apply to the base branch, which is not modelled
  const [, kind, name] = /^refs\/(heads|tags)\/(.+)$/.exec(ref) ?? [];
  if (!kind) return false;
  const [include, exclude, other] = kind === 'heads' ? ['branches', 'branches-ignore', ['tags', 'tags-ignore']] : ['tags', 'tags-ignore', ['branches', 'branches-ignore']];
  const matches = key => (filters[key] ?? []).some(p => globToRegExp(p).test(name));
  if (filters[include]) return matches(include);
  if (filters[exclude]) return !matches(exclude);
  return !other.some(k => filters[k]); // filtering only the other ref kind excludes this one
}

export function simulate(text, options = {}) {
  const workflow = parse(text);
  if (!workflow || typeof workflow.jobs !== 'object') throw new Error('Workflow has no jobs');
  if (!triggered(workflow.on, options.event ?? 'push', options.ref ?? 'refs/heads/master')) return { triggered: false, jobs: {}, artifacts: {}, calls: [] };
  const root = mkdtempSync(join(tmpdir(), 'gha-sim-'));
  const bin = join(root, 'bin'), store = join(root, 'artifacts'), log = join(root, 'calls.log');
  mkdirSync(bin); mkdirSync(store); writeFileSync(log, '');
  // sudo never reaches the host: runner maintenance (apt, disk cleanup) is only logged.
  for (const [name, body] of Object.entries({ sudo: 'exit 0', ...(options.commands ?? {}) })) {
    writeFileSync(join(bin, name), `#!/usr/bin/env bash\nprintf '%s\\n' "${name}${'${*:+ $*}'}" >> "$SIM_LOG"\n${body}\n`);
    chmodSync(join(bin, name), 0o755);
  }
  const handlers = { ...builtinActions, ...(options.actions ?? {}) };
  const event = options.event ?? 'push';
  const github = {
    event_name: event, ref: options.ref ?? 'refs/heads/master', sha: options.sha ?? 'a'.repeat(40),
    repository: options.repository ?? 'owner/repo', run_id: '1234', run_attempt: '1', workflow: workflow.name ?? '', token: 'simulated-token',
    event: { before: options.before ?? 'b'.repeat(40), ...(options.payload ?? {}) },
  };
  github.ref_name = github.ref.replace(/^refs\/(heads|tags)\//, '');
  const artifacts = {}, results = {};
  try {
    runWorkflow(workflow, { github, handlers, root, bin, store, log, artifacts, options }, { inputs: options.inputs ?? {}, secrets: options.secrets ?? {}, prefix: '' }, results);
    const calls = readFileSync(log, 'utf8').split('\n').filter(Boolean);
    return { triggered: true, jobs: results, artifacts, calls, root };
  }
  finally {
    if (!options.keep) rmSync(root, { recursive: true, force: true });
  }
}

/**
 * Run a workflow's jobs in dependency order into `results`. A job calling a local reusable workflow runs the called
 * workflow's jobs with its `with` inputs and passed secrets (only declared ones are accepted, like GitHub); it fails
 * if any of them fails, and exposes them as `jobs`.
 */
function runWorkflow(workflow, shared, scope, results) {
  const { github, options } = shared;
  const order = topological(workflow.jobs);
  const ancestors = id => { const seen = new Set(); const walk = j => needsOf(workflow.jobs[j]).forEach(n => { if (!seen.has(n)) { seen.add(n); walk(n); } }); walk(id); return [...seen]; };
  for (const id of order) {
    const job = workflow.jobs[id];
    for (const key of unsupportedJobKeys) if (job[key] !== undefined) throw new Error(`Job ${id}: ${key} is not simulated`);
    const needs = Object.fromEntries(needsOf(job).map(n => [n, { result: results[n].result, outputs: results[n].outputs }]));
    const all = ancestors(id).map(a => results[a].result);
    const jobStatus = {
      success: () => needsOf(job).every(n => results[n].result === 'success') && !all.some(r => r === 'failure' || r === 'cancelled'),
      failure: () => all.includes('failure'),
      always: () => true,
      cancelled: () => false,
    };
    const base = { github, needs, secrets: scope.secrets, vars: {}, inputs: scope.inputs, env: { ...(workflow.env ?? {}) } };
    if (!condition(job.if, { ...base, __status: jobStatus })) {
      results[id] = { result: 'skipped', outputs: {}, steps: [], summary: '' };
      continue;
    }
    if (typeof job.uses === 'string') {
      const file = job.uses.replace(/^\.\//, '');
      const text = options.checkout?.[file];
      if (!/^\.\/\.github\/workflows\//.test(job.uses) || text === undefined) throw new Error(`Job ${id}: reusable workflow ${job.uses} not found`);
      const called = parse(text);
      const declared = called.on?.workflow_call ?? (() => { throw new Error(`${file} is not callable`); })();
      const value = v => interpolate(toText(v), base);
      const inputs = Object.fromEntries(Object.entries(job.with ?? {}).map(([k, v]) => [k, value(v)]));
      for (const [k, spec] of Object.entries(declared.inputs ?? {})) if (spec.required && inputs[k] === undefined) throw new Error(`Job ${id}: input ${k} required by ${file}`);
      for (const k of Object.keys(inputs)) if (!Object.hasOwn(declared.inputs ?? {}, k)) throw new Error(`Job ${id}: ${file} declares no input ${k}`);
      for (const k of Object.keys(job.secrets ?? {})) if (!Object.hasOwn(declared.secrets ?? {}, k)) throw new Error(`Job ${id}: ${file} declares no secret ${k}`);
      const secrets = Object.fromEntries(Object.entries(job.secrets ?? {}).map(([k, v]) => [k, value(v)]));
      const sub = {};
      runWorkflow(called, shared, { inputs, secrets, prefix: `${scope.prefix}${id}/` }, sub);
      const list = Object.values(sub);
      results[id] = { result: list.some(j => j.result === 'failure') ? 'failure' : 'success', outputs: {}, steps: list.flatMap(j => j.steps), summary: list.map(j => j.summary).join(''), jobs: sub };
      continue;
    }
    const context = { workflow, base, ...shared };
    if (!job.strategy) { results[id] = runJob(scope.prefix + id, job, context); continue; }
    // Like GitHub: any failed cell fails the job; with fail-fast, later cells are cancelled.
    const cells = [];
    for (const [n, cell] of cellsOf(job).entries())
      cells.push(job.strategy['fail-fast'] && cells.some(c => c.result === 'failure') ? { result: 'cancelled', outputs: {}, steps: [], summary: '' } : runJob(`${scope.prefix}${id}-${n}`, cell, context));
    const result = cells.some(c => c.result === 'failure') ? 'failure' : cells.some(c => c.result === 'cancelled') ? 'cancelled' : 'success';
    results[id] = { result, outputs: {}, steps: cells.flatMap(c => c.steps), summary: cells.map(c => c.summary).join(''), cells };
  }
  // Names may be expressions of the run (e.g. the event), as GitHub shows them in the checks list.
  for (const id of order) results[id].name = interpolate(toText(workflow.jobs[id].name ?? id), { github, inputs: scope.inputs, secrets: scope.secrets, vars: {}, env: {} });
}

function runJob(id, job, { base, handlers, root, bin, store, log, artifacts, options }) {
  const workspace = join(root, 'jobs', id, 'workspace'), temp = join(root, 'jobs', id, 'temp');
  mkdirSync(workspace, { recursive: true }); mkdirSync(temp, { recursive: true });
  // Repository files only reach jobs that check the repository out; `files` stand for the runner's environment.
  const checkedOut = (job.steps ?? []).some(s => /^actions\/checkout@/.test(s.uses ?? '')) ? options.checkout ?? {} : {};
  for (const [file, content] of Object.entries({ ...checkedOut, ...(options.files ?? {}) })) {
    mkdirSync(dirname(join(workspace, file)), { recursive: true });
    writeFileSync(join(workspace, file), content);
    if (/(^|\/)gradlew$|\.sh$/.test(file)) chmodSync(join(workspace, file), 0o755);
  }
  const summaryFile = join(temp, 'summary.md');
  writeFileSync(summaryFile, '');
  const steps = [], stepsCtx = {};
  let failed = false, envFile = {};
  const stepStatus = { success: () => !failed, failure: () => failed, always: () => true, cancelled: () => false };
  const runner = { os: 'Linux', arch: 'X64', temp, name: String(job['runs-on'] ?? '') };
  const jobEnvRaw = job.env ?? {};
  for (const [index, step] of (job.steps ?? []).entries()) {
    const ctx0 = { ...base, runner, steps: stepsCtx, job: { status: failed ? 'failure' : 'success' } };
    const env = { ...base.env };
    for (const [k, v] of Object.entries(jobEnvRaw)) env[k] = interpolate(v, { ...ctx0, env });
    Object.assign(env, envFile);
    const ctx = { ...ctx0, env, __status: stepStatus };
    const record = { id: step.id, name: step.name ?? step.run ?? step.uses, outcome: 'skipped', conclusion: 'skipped', outputs: {}, log: '' };
    if (condition(step.if, ctx)) {
      for (const [k, v] of Object.entries(step.env ?? {})) env[k] = interpolate(v, ctx);
      const outputFile = join(temp, `output-${index}`), envOut = join(temp, `env-${index}`);
      writeFileSync(outputFile, ''); writeFileSync(envOut, '');
      const processEnv = {
        PATH: `${bin}:${dirname(process.execPath)}:${process.env.PATH}`, HOME: process.env.HOME ?? temp, LANG: 'C.UTF-8', CI: 'true',
        GITHUB_ACTIONS: 'true', GITHUB_EVENT_NAME: base.github.event_name, GITHUB_REF: base.github.ref, GITHUB_SHA: base.github.sha,
        GITHUB_REPOSITORY: base.github.repository, GITHUB_SERVER_URL: 'https://github.com', GITHUB_RUN_ID: base.github.run_id, GITHUB_WORKSPACE: workspace,
        GITHUB_OUTPUT: outputFile, GITHUB_ENV: envOut, GITHUB_STEP_SUMMARY: summaryFile, RUNNER_TEMP: temp, RUNNER_OS: 'Linux', SIM_LOG: log,
        ...Object.fromEntries(Object.entries(env).map(([k, v]) => [k, toText(v)])),
      };
      const cwd = join(workspace, step['working-directory'] ?? job.defaults?.run?.['working-directory'] ?? '.');
      const exec = (script, o = {}) => bash(script, { cwd: o.cwd ?? cwd, env: processEnv, strict: true });
      try {
        if (typeof step.run === 'string') {
          if (!existsSync(cwd)) throw new Error(`Working directory missing: ${step['working-directory']}`);
          const shell = step.shell ?? job.defaults?.run?.shell;
          if (shell !== undefined && shell !== 'bash' && shell !== 'sh') throw new Error(`Shell ${shell} is not simulated`);
          const r = bash(interpolate(step.run, ctx), { cwd, env: processEnv, strict: shell === 'bash' });
          record.log = r.log;
          record.outcome = r.status === 0 ? 'success' : 'failure';
        }
        else if (typeof step.uses === 'string') {
          const action = step.uses.replace(/@.*$/, '');
          const handler = handlers[action];
          if (!handler) throw new Error(`No simulator handler for action ${action}`);
          const withValues = Object.fromEntries(Object.entries(step.with ?? {}).map(([k, v]) => [k, interpolate(toText(v), ctx)]));
          const result = handler({ with: withValues, env: processEnv, workspace, cwd, temp, store, artifacts, exec, setEnv: (k, v) => { envFile[k] = v; } }) ?? {};
          record.outcome = result.outcome ?? 'success';
          record.outputs = { ...(result.outputs ?? {}) };
        }
        else throw new Error(`Step ${index} of ${id} has neither run nor uses`);
      }
      catch (e) {
        record.outcome = 'failure';
        record.log += `\n[simulator] ${e instanceof Error ? e.message : String(e)}`;
      }
      Object.assign(record.outputs, readKeyValueFile(outputFile));
      envFile = { ...envFile, ...readKeyValueFile(envOut) };
      const soft = step['continue-on-error'] !== undefined && truthy(typeof step['continue-on-error'] === 'string' ? interpolate(step['continue-on-error'], ctx) === 'true' : step['continue-on-error']);
      record.conclusion = record.outcome === 'failure' && soft ? 'success' : record.outcome;
      if (record.conclusion === 'failure') failed = true;
    }
    steps.push(record);
    if (step.id) stepsCtx[step.id] = { outcome: record.outcome, conclusion: record.conclusion, outputs: record.outputs };
  }
  const outCtx = { ...base, runner, steps: stepsCtx };
  const outputs = Object.fromEntries(Object.entries(job.outputs ?? {}).map(([k, v]) => [k, interpolate(v, outCtx)]));
  return { result: failed ? 'failure' : 'success', outputs, steps, summary: readFileSync(summaryFile, 'utf8') };
}

/** The major version of this host's bash: macOS has 3.2, while release scripts run on Ubuntu. */
export const bashMajor = Number(spawnSync('bash', ['-c', 'echo ${BASH_VERSINFO[0]}'], { encoding: 'utf8' }).stdout.trim());
/** Simulate the generated workflow with the other generated files (e.g. scripts) as repository content. */
export function simulateGenerated(files, options = {}) {
  const workflow = '.github/workflows/ci.yml';
  return simulate(files[workflow], { ...options, checkout: Object.fromEntries(Object.entries(files).filter(([p]) => p !== workflow)) });
}
