// Secrets setup: find the secrets workflows reference, report the missing ones, stub and upload them from an env file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, chmodSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
const workflow = `name: Publish
on: workflow_dispatch
jobs:
  build:
    runs-on: ubuntu-24.04
    steps:
      - run: make
        env:
          TOKEN: \${{ secrets.SET_IN_REPO }}
          ORG: \${{ secrets.ORG_ONE }}
          AUTH: \${{ secrets.GITHUB_TOKEN }}
          OTHER: \${{ secrets.MISSING_A || secrets.SET_IN_REPO }}
  deploy:
    runs-on: ubuntu-24.04
    environment: prod
    steps:
      - run: deploy
        env:
          KEY: \${{ secrets.SET_IN_ENV }}
          SIGNING: \${{ secrets.MISSING_B }}
`;
function repository(t) {
  const root = mkdtempSync(join(tmpdir(), 'gha-gen-secrets-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, '.github/workflows'), { recursive: true });
  writeFileSync(join(root, '.github/workflows/publish.yml'), workflow);
  const bin = join(root, 'bin'), log = join(root, 'gh.log');
  mkdirSync(bin);
  writeFileSync(join(bin, 'gh'), `#!/usr/bin/env bash
printf 'ARGS %s\\n' "$*" >> '${log}'
case "$*" in
  "secret list --env prod --json name") echo '[{"name":"SET_IN_ENV"}]';;
  "secret list --json name") echo '[{"name":"SET_IN_REPO"}]';;
  *organization-secrets*) echo '{"secrets":[{"name":"ORG_ONE"}]}';;
  "secret set "*) printf 'VALUE %s<<%s>>\\n' "$3" "$(cat)" >> '${log}';;
  *) exit 1;;
esac`);
  chmodSync(join(bin, 'gh'), 0o755);
  const run = (...args) => spawnSync(process.execPath, [cli, 'secrets', ...args, '--root', root], { cwd: root, encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${dirname(process.execPath)}:${process.env.PATH}` } });
  return { root, run, log: () => existsSync(log) ? readFileSync(log, 'utf8') : '' };
}

// The gh stub is a bash script, which Windows cannot run as a command; the code under test is platform-neutral.
const ghStub = { skip: process.platform === 'win32' && 'gh is stubbed with a bash script' };

test('reports the referenced secrets set nowhere they can be read from', ghStub, t => {
  const { run } = repository(t);
  const r = run();
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stdout, /missing\s+MISSING_A\b.*publish\.yml/);
  assert.match(r.stdout, /missing\s+MISSING_B\b.*environment prod/);
  assert.match(r.stdout, /set\s+SET_IN_REPO\b.*repository/);
  assert.match(r.stdout, /set\s+ORG_ONE\b.*organization/);
  assert.match(r.stdout, /set\s+SET_IN_ENV\b.*environment prod/);
  assert.doesNotMatch(r.stdout, /GITHUB_TOKEN/);
});

test('jobs that only pass secrets to a called workflow do not need them themselves', ghStub, t => {
  const { root, run } = repository(t);
  // The called job reads SET_IN_ENV from its environment, which takes precedence over the passed value.
  writeFileSync(join(root, '.github/workflows/ci.yml'), `on: push
jobs:
  publish:
    uses: ./.github/workflows/publish.yml
    secrets:
      SET_IN_ENV: \${{ secrets.SET_IN_ENV }}
`);
  const r = run();
  assert.doesNotMatch(r.stdout, /missing\s+SET_IN_ENV/);
  assert.doesNotMatch(r.stdout, /ci\.yml/);
});

test('--stub adds the missing secrets to the env file without touching existing entries', ghStub, t => {
  const { root, run } = repository(t);
  writeFileSync(join(root, '.env'), '# mine\nUNRELATED=keep\nMISSING_A=already-there\n');
  const r = run('--stub');
  assert.equal(r.status, 0, r.stderr);
  const text = readFileSync(join(root, '.env'), 'utf8');
  assert.ok(text.startsWith('# mine\nUNRELATED=keep\nMISSING_A=already-there\n'), text);
  assert.match(text, /^# .*publish\.yml.*\nMISSING_B=$/m);
  assert.equal(text.match(/^MISSING_A=/gm).length, 1);
  assert.doesNotMatch(text, /SET_IN_REPO|ORG_ONE|SET_IN_ENV|GITHUB_TOKEN/);
  assert.doesNotMatch(r.stdout + r.stderr, /already-there/);
});

test('--stub creates the file named by --file', ghStub, t => {
  const { root, run } = repository(t);
  assert.equal(run('--stub', '--file', 'ci.env').status, 0);
  assert.match(readFileSync(join(root, 'ci.env'), 'utf8'), /^MISSING_A=\nMISSING_B=|^MISSING_A=$/m);
  assert.equal(existsSync(join(root, '.env')), false);
});

test('--set uploads the missing secrets that have values through stdin, never echoing them', ghStub, t => {
  const { root, run, log } = repository(t);
  writeFileSync(join(root, '.env'), 'MISSING_A=secret-a\nexport MISSING_B="line one\\nline two"\nSET_IN_REPO=not-uploaded\n');
  const r = run('--set');
  assert.equal(r.status, 0, r.stderr);
  const calls = log();
  assert.match(calls, /VALUE MISSING_A<<secret-a>>/);
  assert.match(calls, /VALUE MISSING_B<<line one\nline two>>/);
  assert.doesNotMatch(calls, /SET_IN_REPO<</, 'secrets already set are left alone');
  assert.doesNotMatch(calls.split('\n').filter(l => l.startsWith('ARGS')).join('\n'), /secret-a|line one/, 'values never reach arguments');
  assert.doesNotMatch(r.stdout + r.stderr, /secret-a|line one|not-uploaded/);
  assert.match(r.stdout, /MISSING_A/);
});

test('--set keeps reporting secrets left empty in the env file', ghStub, t => {
  const { root, run, log } = repository(t);
  writeFileSync(join(root, '.env'), 'MISSING_A=secret-a\nMISSING_B=\n');
  const r = run('--set');
  assert.equal(r.status, 1);
  assert.match(r.stdout, /missing\s+MISSING_B/);
  assert.doesNotMatch(log(), /VALUE MISSING_B/);
});

test('--set refuses an env file tracked by Git', ghStub, t => {
  const { root, run, log } = repository(t);
  writeFileSync(join(root, '.env'), 'MISSING_A=secret-a\n');
  for (const args of [['init', '-q'], ['add', '.env']]) spawnSync('git', args, { cwd: root });
  const r = run('--set');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /tracked by Git/);
  assert.doesNotMatch(log(), /VALUE/);
});

test('env files accept quoted multi-line values and comments, and errors never show values', async () => {
  const { parseEnvFile } = await import('../dist/internal/secrets/secrets.js');
  const values = parseEnvFile("# comment\nA=plain # note\nB='-----BEGIN KEY-----\nabc\n-----END KEY-----'\nC=\"say \\\"hi\\\"\"\r\nD=\n");
  assert.deepEqual([...values], [['A', 'plain'], ['B', '-----BEGIN KEY-----\nabc\n-----END KEY-----'], ['C', 'say "hi"'], ['D', '']]);
  assert.throws(() => parseEnvFile('OK=1\nnot a secret-value line\n'), e => /line 2/.test(e.message) && !/secret-value/.test(e.message));
  assert.throws(() => parseEnvFile('K="unterminated\n'), /line 1/);
});
