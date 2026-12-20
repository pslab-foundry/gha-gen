import type { EcosystemModule } from '../../api/configuration.js';
import { choice, keys, runnerList, setup, string, strings } from '../compiler/input.js';
import { artifacts, command, task } from './common.js';
export const genericModule: EcosystemModule = { profiles: ['generic'], contribute(c) { const o = c.options; keys(o, ['runner', 'stage', 'commands', 'setup', 'artifacts'], 'generic options'); const stage = choice(o.stage, 'generic stage', ['build', 'test'] as const, 'test'); const runner = runnerList([string(o.runner, 'runner', 'ubuntu-latest')], 'runner', [])[0]!; return [task(c, stage, runner, 'generic', [...strings(o.commands, 'commands').map(s => command(c, s)), ...artifacts(c, o.artifacts)], { setup: setup(o.setup, 'setup'), setupKey: `generic:${c.path}` })]; } };
