#!/usr/bin/env node
// Refresh test/fixtures/action-metadata.json from the action.yml of every catalog action at its pinned ref.
// It also verifies that every pinned SHA is still what the recorded release tag resolves to.
// Usage: npm run build && node scripts/refresh-action-metadata.mjs   (GITHUB_TOKEN raises API rate limits)
import { writeFileSync } from 'node:fs';
import { parse } from 'yaml';
import { defaultActions, pinnedVersions } from '../dist/internal/compiler/catalog.js';

const headers = process.env.GITHUB_TOKEN ? { authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {};
let mismatches = 0;
for (const [ref, tag] of pinnedVersions) {
  const [path, sha] = ref.split('@');
  const [owner, repo] = path.split('/');
  const response = await fetch(`https://api.github.com/repos/${owner}/${repo}/commits/${tag}`, { headers });
  if (!response.ok) throw new Error(`Cannot resolve ${path}@${tag}: HTTP ${response.status}`);
  const resolved = (await response.json()).sha;
  if (resolved !== sha) { mismatches++; console.error(`${path}@${tag} resolves to ${resolved}, catalog pins ${sha}`); }
}
if (mismatches) process.exit(1);

const metadata = {};
for (const ref of [...new Set(Object.values(defaultActions))].sort()) {
  const [path, version] = ref.split('@');
  const [owner, repo, ...sub] = path.split('/');
  let text;
  for (const file of ['action.yml', 'action.yaml']) {
    const response = await fetch(`https://raw.githubusercontent.com/${owner}/${repo}/${version}/${[...sub, file].join('/')}`);
    if (response.ok) { text = await response.text(); break; }
  }
  if (text === undefined) throw new Error(`No action metadata for ${ref}`);
  const action = parse(text);
  metadata[ref] = {
    inputs: Object.keys(action.inputs ?? {}).sort(),
    required: Object.entries(action.inputs ?? {}).filter(([, input]) => input?.required && input.default === undefined).map(([name]) => name).sort(),
    outputs: Object.keys(action.outputs ?? {}).sort(),
  };
}
writeFileSync(new URL('../test/fixtures/action-metadata.json', import.meta.url), JSON.stringify(metadata, null, 2) + '\n');
console.log(`Recorded ${Object.keys(metadata).length} actions.`);
