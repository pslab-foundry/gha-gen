// Choices gha-gen makes for every repository have a key in the configuration, defaulting to that choice.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import Ajv2020 from 'ajv/dist/2020.js';
import { parse } from 'yaml';
import { compile, generateFiles } from '../dist/api/index.js';

const schema = JSON.parse(readFileSync(new URL('../schemas/config.schema.json', import.meta.url), 'utf8'));
const validate = new Ajv2020({ allErrors: true, strict: false }).compile(schema);
const generic = (commands, extra = {}) => ({ schemaVersion: 1, profile: 'generic', options: { commands }, ...extra });
const steps = files => Object.values(parse(files['.github/workflows/ci.yml']).jobs).flatMap(j => j.steps);

test('retention sets how long artifacts and task reports are kept, unless an artifact says otherwise', () => {
  const config = retention => ({ schemaVersion: 1, profile: 'generic', documentation: { command: 'true', path: 'site' }, ...(retention ? { retention } : {}),
    options: { commands: ['true'], artifacts: [{ name: 'dist', paths: ['dist'] }, { name: 'kept', paths: ['kept'], retentionDays: 90 }] } });
  const days = retention => Object.fromEntries(steps(generateFiles(config(retention))).filter(s => s.with?.['retention-days']).map(s => [s.with.name, s.with['retention-days']]));
  assert.deepEqual(days(), { dist: 30, kept: 90, 'gha-gen-reports-test': 7, 'documentation-site': 30 });
  assert.deepEqual(days({ artifacts: 14, reports: 3 }), { dist: 14, kept: 90, 'gha-gen-reports-test': 3, 'documentation-site': 14 });
  assert.ok(validate(config({ artifacts: 14 })), JSON.stringify(validate.errors));
  for (const bad of [{ artifacts: 0 }, { reports: 91 }, { reports: '7' }, { logs: 1 }]) {
    assert.throws(() => compile(config(bad)), /retention/, JSON.stringify(bad));
    assert.equal(validate(config(bad)), false, JSON.stringify(bad));
  }
});

test('scripts.always and scripts.never choose, by step name, what becomes a script', () => {
  const commands = [{ name: 'Short one', run: 'true' }, { name: 'Long one', run: 'echo one\necho two' }];
  const inline = scripts => steps(generateFiles(generic(commands, scripts ? { scripts } : {}))).filter(s => / one$/.test(s.name)).map(s => !s.run.includes('.github/scripts/'));
  assert.deepEqual(inline(), [true, false]);
  assert.deepEqual(inline({ always: ['Short*'], never: ['Long one'] }), [false, true]);
  assert.deepEqual(inline({ width: 80, never: ['*'] }), [true, true]);
  assert.ok(validate(generic(['true'], { scripts: { always: ['a'], never: ['b'] } })), JSON.stringify(validate.errors));
  assert.throws(() => generateFiles(generic(commands, { scripts: { never: ['Nothing like it'] } })), /scripts\.never: pattern Nothing like it matches no step/);
  assert.throws(() => generateFiles(generic(commands, { scripts: { always: ['Long*'], never: ['Long one'] } })), /Long one.*always.*never/);
  // Scripts cannot evaluate expressions.
  const expression = generateFiles(generic([{ name: 'Commit', run: 'echo ${{ github.sha }}' }], { scripts: { always: ['Commit'] } }));
  assert.equal(steps(expression).find(s => s.name === 'Commit').run, 'echo ${{ github.sha }}');
});

test('toolchain suites follow a naming convention unless mapped: <task> on the Gradle runtime, <task>Jdk<version> elsewhere', () => {
  const commands = (profile, java) => compile({ schemaVersion: 1, profile, options: { os: ['ubuntu-latest'], java: { strategy: 'toolchains', versions: ['17', '21'], ...java } } })
    .tasks.filter(t => t.stage === 'test').map(t => t.operations[0].command.split(' --')[0]);
  assert.deepEqual(commands('kotlin-jvm'), ['./gradlew testJdk17', './gradlew test']);
  assert.deepEqual(commands('kotlin-mpp'), ['./gradlew jvmTestJdk17', './gradlew jvmTest']);
  assert.deepEqual(commands('kotlin-jvm', { taskMap: { 'temurin:17': ['oldTest'] } }), ['./gradlew oldTest', './gradlew test']);
  assert.throws(() => commands('kotlin-jvm', { vendors: ['temurin', 'zulu'] }), /task map entry zulu:17/, 'one name cannot tell vendors apart');
});
