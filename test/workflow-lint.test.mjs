// Static validation of every generated reference workflow with external linters and action contracts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { compile, generateFiles } from '../dist/api/index.js';
import { defaultActions, runnerImages } from '../dist/internal/compiler/catalog.js';
import { linter, referenceConfigs } from './support/configs.mjs';

const configs = referenceConfigs();
const metadata = JSON.parse(readFileSync(new URL('fixtures/action-metadata.json', import.meta.url), 'utf8'));

function renderAll(t) {
  const dir = mkdtempSync(join(tmpdir(), 'gha-lint-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, '.github/workflows'), { recursive: true });
  // actionlint releases lag GitHub's runner images; declare the catalog's images so new ones are not flagged.
  writeFileSync(join(dir, '.github/actionlint.yaml'), `self-hosted-runner:\n  labels: ${JSON.stringify(Object.values(runnerImages))}\n`);
  // Every generated workflow, e.g. publication workflows next to ci.yml.
  const files = configs.flatMap(({ name, config }) => Object.entries(generateFiles(config)).filter(([p]) => p.startsWith('.github/workflows/')).map(([p, text]) => {
    const file = join(dir, '.github/workflows', `${name}-${p.split('/').pop()}`);
    writeFileSync(file, text);
    return file;
  }));
  return { dir, files };
}

function requireLinter(t, name) {
  const command = linter(name);
  if (!command && process.env.CI) assert.fail(`${name} is required in CI (install it or uv)`);
  if (!command) t.skip(`${name} unavailable; install it or uv`);
  return command;
}

test('every catalog action has recorded metadata for its exact pinned reference', () => {
  for (const ref of Object.values(defaultActions)) assert.ok(metadata[ref], `refresh action metadata for ${ref} (scripts/refresh-action-metadata.mjs)`);
});

test('generated steps pass only declared inputs and all required inputs to catalog actions', () => {
  for (const { name, config } of configs) {
    for (const [jobId, job] of Object.entries(compile(config).workflow.jobs)) {
      for (const step of (job.steps ?? []).filter(s => s.uses && metadata[s.uses])) {
        const contract = metadata[step.uses];
        const given = Object.keys(step.with ?? {});
        for (const input of given) assert.ok(contract.inputs.includes(input), `${name}/${jobId}: ${step.uses} has no input ${input}`);
        for (const input of contract.required) assert.ok(given.includes(input), `${name}/${jobId}: ${step.uses} requires ${input}`);
      }
    }
  }
});

test('actionlint (with shellcheck when installed) accepts every generated reference workflow', t => {
  const command = requireLinter(t, 'actionlint');
  if (!command) return;
  const { dir, files } = renderAll(t);
  const r = spawnSync(command[0], [...command.slice(1), '-config-file', join(dir, '.github/actionlint.yaml'), ...files], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

test('zizmor finds no security issues in any generated reference workflow', t => {
  const command = requireLinter(t, 'zizmor');
  if (!command) return;
  const { dir } = renderAll(t);
  // Informational findings are advice, e.g. trusted publishing, which GitHub Packages registries do not offer.
  const r = spawnSync(command[0], [...command.slice(1), '--offline', '--format=plain', '--min-severity=low', join(dir, '.github/workflows')], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

test('shellcheck accepts every generated script', t => {
  const command = requireLinter(t, 'shellcheck');
  if (!command) return;
  const dir = mkdtempSync(join(tmpdir(), 'gha-scripts-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const files = [];
  for (const { name, config } of configs)
    for (const [path, text] of Object.entries(generateFiles(config)).filter(([p]) => p.endsWith('.sh'))) {
      const file = join(dir, `${name}-${path.split('/').pop()}`);
      writeFileSync(file, text);
      files.push(file);
    }
  const r = spawnSync(command[0], [...command.slice(1), '--shell=bash', ...files], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});
