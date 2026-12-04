#!/usr/bin/env node
// Refresh test/fixtures/action-metadata.json from the action.yml of every catalog action at its pinned ref.
// Usage: npm run build && node scripts/refresh-action-metadata.mjs
import { writeFileSync } from 'node:fs';
import { parse } from 'yaml';
import { defaultActions } from '../dist/internal/compiler/catalog.js';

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
