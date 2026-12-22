#!/usr/bin/env node
/**
 * Install or remove this repository's local Git hooks (never tracked: they live in .git/hooks).
 *
 * node scripts/githooks.mjs install|uninstall [HOOK...]   # default: all hooks
 * node scripts/githooks.mjs prepare                       # npm prepare: install all, outside CI, never failing
 * node scripts/githooks.mjs check-msg|check-ai FILE       # used by commit-msg
 *
 * Several hooks may share one Git hook file (e.g. commit-msg); each is a tagged line in it.
 */
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const MARKER = '# project-githook';
/** Hook name -> [Git hook file, command]. */
export const HOOKS = {
  'pre-commit': ['pre-commit', 'npm run static-checks'],
  'no-ai-signature': ['commit-msg', 'node scripts/githooks.mjs check-ai "$1"'],
  'conventional-commits': ['commit-msg', 'node scripts/githooks.mjs check-msg "$1"'],
  'pre-push': ['pre-push', 'npm run static-checks && npm test'],
};
const TAG = /# githook:(\S+)$/gm;
const TYPES = 'build|chore|ci|docs|feat|fix|perf|refactor|revert|style|test';
const CONVENTIONAL = new RegExp(`^(${TYPES})(\\([^()\\s][^()]*\\))?!?: \\S`);
// Messages git writes itself (merges, reverts, autosquash) are let through.
const EXEMPT = /^(Merge |Revert "|fixup! |squash! |amend! )/;
// AI assistants' trailers and footers; a plain mention of a tool in the text is fine.
const AI = String.raw`claude|anthropic|codex|openai|chatgpt|gpt-?\d|copilot|gemini|cursor|aider|devin`;
const AI_SIGNATURE = new RegExp(String.raw`^\s*(co-authored-by|signed-off-by|assisted-by|generated-by):.*\b(${AI})\b|generated (with|by)\b.*\b(${AI})\b|noreply@(anthropic|openai)\.com`, 'i');
const SCISSORS = '# ------------------------ >8 ------------------------';

const hooksDir = () => execFileSync('git', ['rev-parse', '--git-path', 'hooks'], { encoding: 'utf8' }).trim();
export const isOurs = path => existsSync(path) && readFileSync(path, 'utf8').includes(MARKER);
export const installed = path => new Set(isOurs(path) ? [...readFileSync(path, 'utf8').matchAll(TAG)].map(m => m[1]) : []);

function write(path, names) {
  if (!names.size) return rmSync(path, { force: true });
  const lines = Object.entries(HOOKS).filter(([n]) => names.has(n)).map(([n, [, cmd]]) => `${cmd} || exit 1  # githook:${n}`);
  writeFileSync(path, ['#!/bin/sh', MARKER, ...lines, ''].join('\n'));
  chmodSync(path, statSync(path).mode | 0o111);
}
function install(names, dir) {
  mkdirSync(dir, { recursive: true });
  let failed = 0;
  for (const name of names) {
    const path = join(dir, HOOKS[name][0]);
    if (existsSync(path) && !isOurs(path)) {
      console.log(`${name}: skipped, ${path} exists and was not installed by this script`);
      failed = 1;
      continue;
    }
    write(path, new Set([...installed(path), name]));
    console.log(`${name}: installed`);
  }
  return failed;
}
function uninstall(names, dir) {
  for (const name of names) {
    const path = join(dir, HOOKS[name][0]), now = installed(path);
    if (now.has(name)) {
      now.delete(name);
      write(path, now);
      console.log(`${name}: removed`);
    }
    else console.log(`${name}: not installed`);
  }
  return 0;
}
/** The message without comments and without the diff that `commit -v` appends. */
const message = file => readFileSync(file, 'utf8').split(SCISSORS)[0].split(/\r?\n/).filter(s => !s.startsWith('#'));
export function checkAi(file) {
  const signed = message(file).filter(s => AI_SIGNATURE.test(s));
  if (signed.length) console.error(['commit-msg: remove the AI assistant signature:', ...signed].join('\n  '));
  return signed.length ? 1 : 0;
}
export function checkMsg(file) {
  const subject = message(file).find(s => s.trim()) ?? '';
  if (CONVENTIONAL.test(subject) || EXEMPT.test(subject)) return 0;
  console.error(`commit-msg: not a Conventional Commit: ${JSON.stringify(subject)}\nexpected '<type>[(scope)][!]: <description>', type one of ${TYPES.replaceAll('|', ', ')}`);
  return 1;
}
/** Run a command; `dir` defaults to this clone's hooks folder, `env` to the process environment. */
export function main(argv, dir, env = process.env) {
  const [command, ...rest] = argv;
  if (rest.length === 1 && (command === 'check-msg' || command === 'check-ai'))
    return (command === 'check-msg' ? checkMsg : checkAi)(rest[0]);
  if (command === 'prepare') {
    // npm runs prepare on every install: CI checkouts need no hooks, and a skipped foreign hook must not fail the install.
    if (env.CI) return 0;
    try {
      install(Object.keys(HOOKS), dir ?? hooksDir());
    }
    catch (e) {
      console.log(`Git hooks not installed: ${e instanceof Error ? e.message : String(e)}`);
    }
    return 0;
  }
  if (command !== 'install' && command !== 'uninstall') {
    console.error('usage: node scripts/githooks.mjs install|uninstall [HOOK...] | prepare | check-msg|check-ai FILE');
    return 2;
  }
  const names = rest.length ? rest : Object.keys(HOOKS);
  const unknown = names.filter(n => !Object.hasOwn(HOOKS, n));
  if (unknown.length) {
    console.log(`unknown hooks: ${unknown.join(', ')}; available: ${Object.keys(HOOKS).join(', ')}`);
    return 2;
  }
  return (command === 'install' ? install : uninstall)(names, dir ?? hooksDir());
}
if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
