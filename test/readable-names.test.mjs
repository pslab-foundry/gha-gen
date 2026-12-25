// Names a maintainer meets in the run's page, in the scripts folder and among artifacts say what things are for.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse } from 'yaml';
import { generateFiles, parseConfiguration } from '../dist/api/index.js';

const single = (profile, options, extra = {}) => ({ schemaVersion: 1, profile, options, ...extra });
const workflow = files => parse(files['.github/workflows/ci.yml']);
const steps = files => Object.values(workflow(files).jobs).flatMap(j => j.steps);
const names = files => steps(files).map(s => s.name);
const scripts = files => Object.keys(files).filter(p => p.startsWith('.github/scripts/')).map(p => p.split('/').at(-1));

test('LaTeX steps are named by document, not by the flags of their commands', () => {
  const files = generateFiles(single('latex-paper', { documents: [{ id: 'anonymous', root: 'main.tex', macros: { anonymous: 'true' }, maxPages: 2 }, { id: 'final', root: 'main.tex' }] }));
  assert.ok(names(files).includes('anonymous › Compile main.tex'), names(files).join('\n'));
  assert.ok(names(files).includes('final › Compile main.tex'));
  assert.ok(scripts(files).includes('build-anonymous-compile-main-tex.sh'), scripts(files).join('\n'));
  assert.ok(scripts(files).includes('build-install-tex-dependencies.sh'), 'TeX is one word');
  const proposal = generateFiles(single('latex-proposal', { preprocess: ['mkdir -p build\necho one > build/a.tex', 'echo two'] }));
  assert.ok(names(proposal).includes('Preprocess (1)') && names(proposal).includes('Preprocess (2)'));
  assert.ok(names(generateFiles(single('latex-proposal', { preprocess: ['echo one'] }))).includes('Preprocess'));
});

test('a command\'s environment does not take up its step name', () => {
  const files = generateFiles(single('generic', { commands: ['BROWSER=true CHROME_BIN=\'/usr/bin/google chrome\' ./gradlew :solve:jsBrowserTest --continue --stacktrace --info --no-daemon'] }));
  assert.ok(names(files).some(n => n.startsWith('./gradlew :solve:jsBrowserTest')), names(files).join('\n'));
  assert.ok(scripts(files).includes('test-gradlew-solve-js-browser-test.sh'), scripts(files).join('\n'));
});

test('commands can be given a name', () => {
  const files = generateFiles(single('generic', { commands: [{ name: 'Browser tests', run: 'mkdir -p out\n./browser.sh' }, 'true'] }));
  assert.ok(names(files).includes('Browser tests'));
  assert.ok(scripts(files).includes('test-browser-tests.sh'));
  assert.ok(names(generateFiles(single('latex-proposal', { preprocess: [{ name: 'Draw figures', run: 'make figures' }] }))).includes('Draw figures'));
  for (const bad of [{ run: 'x' }, { name: 'x' }, { name: 'x', run: 'y', env: {} }, 3])
    assert.throws(() => generateFiles(single('generic', { commands: [bad] })), /commands/, JSON.stringify(bad));
});

test('a step that runs a script always has a name', () => {
  const files = generateFiles(single('generic', { setup: [{ run: 'mkdir -p out\necho hi', shell: 'bash' }], commands: ['true'] }));
  for (const step of steps(files)) if (step.run?.includes('.github/scripts/')) assert.ok(step.name, step.run);
  assert.ok(names(files).includes('mkdir -p out …'));
});

test('report artifacts are named after their job, and after the cell in matrix jobs', () => {
  const options = { os: ['ubuntu-latest', 'windows-latest'], versions: ['3.12', '3.13'], coverage: false };
  const uploads = strategy => Object.entries(workflow(generateFiles(single('python-uv', options, { execution: { strategy } }))).jobs)
    .map(([id, j]) => [id, j.steps.find(s => s.name === 'Upload reports')?.with.name]).filter(([, n]) => n);
  for (const strategy of ['parallel', 'by-runtime', 'compact'])
    for (const [id, name] of uploads(strategy)) assert.equal(name, `gha-gen-reports-${id}`, strategy);
  assert.deepEqual(uploads('matrix'), [['build', 'gha-gen-reports-build'], ['test', 'gha-gen-reports-${{ matrix.task }}']]);
});

test('pinned actions of the configuration keep the version written beside them', () => {
  const sha = 'a'.repeat(40), other = 'b'.repeat(40);
  const config = parseConfiguration(`schemaVersion: 1
profile: generic
actions:
  checkout: actions/checkout@${other} # v99.1.0
options:
  commands: ['true']
  setup:
    - uses: actions/setup-python@${sha} # v7.1.0
    - {uses: some/action/sub@${sha}} # 1.2.3
documentation: {command: 'true', path: site}
`, 'gha.config.yaml');
  // The CLI copies the configuration to override the script width.
  const text = generateFiles({ ...config, scripts: { width: 90 } })['.github/workflows/ci.yml'];
  for (const pin of [`actions/setup-python@${sha} # v7.1.0`, `some/action/sub@${sha} # 1.2.3`, `actions/checkout@${other} # v99.1.0`])
    assert.ok(text.includes(pin), pin);
  assert.doesNotMatch(text, new RegExp(`@${sha}$`, 'm'));
});
