// Every example plus the repository's own configuration, parsed like the CLI does.
import { readdirSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { parseConfiguration } from '../../dist/api/index.js';

const root = new URL('../../', import.meta.url);
const load = (url, name) => parseConfiguration(readFileSync(url, 'utf8'), name);

export function referenceConfigs() {
  const dir = new URL('examples/', root);
  const examples = readdirSync(dir).filter(f => /\.(json|ya?ml)$/.test(f)).sort()
    .map(f => ({ name: f.replace(/\.(json|ya?ml)$/, ''), config: load(new URL(f, dir), f) }));
  return [...examples, { name: 'self', config: load(new URL('gha.config.yaml', root), 'gha.config.yaml') }];
}

/** Resolve an external linter: on PATH, else through uvx at a pinned version, else null. */
export function linter(name) {
  const pinned = { actionlint: ['uvx', '--from', 'actionlint-py==1.7.12.25', 'actionlint'], zizmor: ['uvx', 'zizmor==1.33.1'], shellcheck: ['uvx', '--from', 'shellcheck-py==0.12.0.1', 'shellcheck'] }[name];
  for (const command of [[name], pinned]) {
    const probe = spawnSync(command[0], [...command.slice(1), '--version'], { encoding: 'utf8' });
    if (!probe.error && probe.status === 0) return command;
  }
  return null;
}
