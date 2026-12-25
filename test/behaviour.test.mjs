// Behavioural tests: generated workflows executed by the local simulator against stubbed tools.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { parse, stringify } from 'yaml';
import { generateFiles } from '../dist/api/index.js';
import { simulate, simulateGenerated } from './support/simulator.mjs';
import { referenceConfigs } from './support/configs.mjs';
import { latestReleases } from '../dist/internal/compiler/runtimes.js';

const bashMajor = Number(spawnSync('bash', ['-c', 'echo ${BASH_VERSINFO[0]}'], { encoding: 'utf8' }).stdout.trim());
const workflowOf = config => generateFiles(config)['.github/workflows/ci.yml'];

/** Tools succeed by default and produce the files a real build would. */
const defaultCommands = {
  uv: 'exit 0', npm: 'exit 0', npx: 'exit 0', sudo: 'exit 0', make: 'mkdir -p build && echo pdf > build/main.pdf',
  // Documents are named after their id, like their output directory.
  latexmk: 'for a in "$@"; do case "$a" in -outdir=*) d="${a#-outdir=}"; j="${d##*/}"; mkdir -p "$d" && echo pdf > "$d/$j.pdf" && echo "Output written on $d/$j.pdf (1 page, 9 bytes)." > "$d/$j.log";; esac; done',
  gh: 'exit 0', python: 'exit 0', python3: 'exit 0', 'xvfb-run': 'while [[ "$1" == -* ]]; do shift; done; exec "$@"',
};
const latexAction = {
  'DanySK/compile-latex-action': step => {
    spawnSync('bash', ['-c', 'echo pdf > main.pdf'], { cwd: step.workspace });
    step.setEnv('LATEX_SUCCESSES', 'main.tex');
  },
};
function filesFor(config) {
  const files = { gradlew: '#!/usr/bin/env bash\nprintf "gradlew %s\\n" "$*" >> "$SIM_LOG"\n', 'main.tex': '' };
  for (const component of Object.values(config.components ?? {})) {
    if (component.path) files[`${component.path}/gradlew`] = files.gradlew;
  }
  if (config.documentation) files[`${config.documentation.path}/index.html`] = 'site';
  // Seed one file per declared artifact path, standing in for build outputs.
  const sample = (base, p) => `${base}${p.replaceAll('**/', '').replaceAll('*', 'sample')}${p.endsWith('/') ? 'sample.txt' : ''}`;
  const components = config.components ? Object.values(config.components) : [{ options: config.options }];
  for (const c of components) for (const a of c.options?.artifacts ?? []) for (const p of a.paths) files[sample(c.path ? `${c.path}/` : '', p)] = 'output';
  return files;
}
const simulateConfig = (config, options = {}) => simulateGenerated(generateFiles(config), {
  files: filesFor(config), ...options,
  commands: { ...defaultCommands, ...(options.commands ?? {}) },
  actions: { ...latexAction, ...(options.actions ?? {}) },
});
const results = run => Object.fromEntries(Object.entries(run.jobs).map(([id, job]) => [id, job.result]));
const failureLog = run => Object.entries(run.jobs).flatMap(([id, j]) => j.steps.filter(s => s.conclusion === 'failure').map(s => `${id} / ${s.name}:${s.log}`)).join('\n');

test('every reference workflow succeeds on a stable-branch push when all tools succeed', () => {
  for (const { name, config } of referenceConfigs()) {
    const run = simulateConfig(config, {
      event: 'push', ref: `refs/heads/${config.branches?.stable?.[0] ?? 'master'}`,
      // semantic-release reports a new version, so managed publications run as well.
      commands: { gh: 'case "$*" in *runs/*) echo 2026-12-04T10:00:00Z;; "release view"*|*git/ref/tags*) exit 1;; esac', date: 'echo 2026.12.04-10-00-00', npx: 'case "$*" in *semantic-release*) echo "tag=1.0.0" >> "$GITHUB_OUTPUT";; esac', docker: 'exit 0' },
    });
    for (const [job, result] of Object.entries(results(run))) {
      if (job === 'release' && config.release?.provider === 'timestamp' && bashMajor < 4) continue; // needs bash >= 4
      assert.equal(result, job === 'release-dry-run' ? 'skipped' : 'success', `${name}: job ${job}\n${failureLog(run)}`);
    }
  }
});

test('on pull requests every validation job runs, while release, publication and Pages deployment are skipped', () => {
  for (const { name, config } of referenceConfigs()) {
    const run = simulateConfig(config, { event: 'pull_request', ref: 'refs/pull/1/merge' });
    const r = results(run);
    assert.equal(r['gate'], 'success', `${name}\n${failureLog(run)}`);
    const privileged = job => ['release', 'release-dry-run', 'release-summary', 'pages'].includes(job) || job.startsWith('publish-');
    for (const [job, result] of Object.entries(r)) assert.equal(result, privileged(job) ? 'skipped' : 'success', `${name}: ${job}`);
  }
});

test('pushes to other branches preview the release instead of making it', () => {
  const self = referenceConfigs().find(c => c.config.release?.dryRun);
  assert.ok(self, 'a reference configuration previews releases');
  const run = simulateConfig(self.config, { event: 'push', ref: 'refs/heads/develop' });
  const r = results(run);
  assert.equal(r['release-dry-run'], 'success', failureLog(run));
  assert.equal(r['release'], 'skipped');
  assert.ok(run.calls.some(c => /semantic-release --dry-run --no-ci --branches develop$/.test(c)), run.calls.filter(c => /semantic/.test(c)).join('\n'));
});

const python = (extra = {}) => ({ schemaVersion: 1, profile: 'python-uv', options: { os: ['ubuntu-latest'], versions: ['3.10', '3.11', '3.12'], coverage: false }, ...extra });
const failOn310 = { uv: 'case "$*" in *"--python 3.10 poe test"*) exit 1;; esac' };

test('a failing suite fails its grouped job and the gate, but independent suites still run and report', () => {
  const run = simulateConfig(python({ release: { provider: 'semantic-release' } }), { commands: failOn310 });
  assert.equal(run.jobs['test-ubuntu'].result, 'failure');
  // The gate's grid reports each suite of the grouped job.
  assert.match(run.jobs.gate.summary, /\| Ubuntu 26\.04 \| ❌ \| ✅ \| ✅ \|/);
  assert.ok(run.calls.includes(`uv run --locked --python ${latestReleases.python['3.12']} poe test`));
  assert.equal(run.jobs['gate'].result, 'failure');
  assert.equal(run.jobs.release.result, 'skipped');
});

test('failFast stops the remaining suites of a job after the first failure', () => {
  const run = simulateConfig(python({ execution: { failFast: true } }), { commands: failOn310 });
  assert.ok(!run.calls.some(c => c.includes(`--python ${latestReleases.python['3.12']} poe test`)), run.calls.join('\n'));
  assert.equal(run.jobs['gate'].result, 'failure');
});

test('a failed shared setup step fails every suite of the job without running them', () => {
  const run = simulateConfig(python(), { actions: { 'astral-sh/setup-uv': () => ({ outcome: 'failure' }) } });
  assert.deepEqual(run.calls.filter(c => c.startsWith('uv ')), []);
  assert.doesNotMatch(run.jobs.gate.summary, /✅/);
  assert.equal(run.jobs['gate'].result, 'failure');
});

test('artifacts marked always are uploaded even after a failed suite', () => {
  const config = { schemaVersion: 1, profile: 'generic', options: { commands: ['make ci'], artifacts: [{ name: 'logs', paths: ['build/*.log'], always: true }] } };
  const run = simulateConfig(config, { commands: { make: 'mkdir -p build && echo log > build/ci.log && exit 1' } });
  assert.equal(run.jobs.test.result, 'failure');
  assert.ok(run.artifacts.logs.includes('ci.log'), run.artifacts.logs);
});

const ignoring = { schemaVersion: 1, profile: 'generic', options: { commands: ['make ci'] }, changes: { ignore: ['README.md', 'docs/**'] }, release: { provider: 'semantic-release' }, branches: { stable: ['master'] } };
const compare = files => ({ gh: `echo '${JSON.stringify({ status: 'ahead', files: files.map(filename => ({ filename })) })}'` });

test('ignored-only pushes skip validation and delivery but keep a green gate', () => {
  const run = simulateConfig(ignoring, { event: 'push', commands: compare(['README.md', 'docs/a.md']) });
  assert.equal(run.jobs.dispatch.outputs.run, 'false');
  assert.deepEqual(results(run), { dispatch: 'success', test: 'skipped', gate: 'success', release: 'skipped' });
});

test('relevant pushes, pull requests and unclassifiable comparisons run full validation', () => {
  for (const [event, commands] of [['push', compare(['src/main.c'])], ['pull_request', {}], ['push', { gh: 'exit 1' }], ['push', { gh: 'echo not-json' }]]) {
    const run = simulateConfig(ignoring, { event, ref: event === 'push' ? 'refs/heads/master' : 'refs/pull/1/merge', commands });
    assert.equal(run.jobs.dispatch.outputs.run, 'true', `${event} ${JSON.stringify(commands)}`);
    assert.equal(run.jobs.test.result, 'success');
    assert.equal(run.jobs['gate'].result, 'success');
    assert.equal(run.jobs.release.result, event === 'push' ? 'success' : 'skipped');
  }
});

test('a failed dispatcher job fails the gate instead of silently skipping validation', () => {
  const workflow = parse(workflowOf(ignoring));
  workflow.jobs.dispatch.steps[0].run = 'exit 1';
  const run = simulate(stringify(workflow), { event: 'push', commands: defaultCommands });
  assert.equal(run.jobs.dispatch.result, 'failure');
  assert.equal(run.jobs['gate'].result, 'failure');
});

test('semantic-release runs only for pushes to release branches or explicit manual dispatch', () => {
  const config = { ...python(), release: { provider: 'semantic-release', manual: true, secrets: { PYPI_TOKEN: 'PYPI_TOKEN' } }, branches: { stable: ['main'] } };
  // Feature branch pushes are validated but never released.
  assert.equal(simulateConfig(config, { event: 'push', ref: 'refs/heads/feature' }).jobs.release.result, 'skipped');
  const cases = [['push', 'refs/heads/main', 'success'], ['pull_request', 'refs/pull/1/merge', 'skipped'], ['workflow_dispatch', 'refs/heads/main', 'success'], ['workflow_dispatch', 'refs/heads/feature', 'skipped']];
  for (const [event, ref, expected] of cases) {
    const run = simulateConfig(config, { event, ref, secrets: { PYPI_TOKEN: 'token' } });
    assert.equal(run.jobs.release.result, expected, `${event} ${ref}`);
    if (expected === 'success') assert.ok(run.calls.includes('npx --no-install semantic-release'));
  }
});

test('Pages artifacts are prepared and deployed only for stable pushes', () => {
  const config = { schemaVersion: 1, profile: 'generic', options: { commands: ['true'] }, documentation: { command: 'mkdir -p site && echo ok > site/index.html', path: 'site', pages: true }, branches: { stable: ['main'] } };
  const pr = simulateConfig(config, { event: 'pull_request', ref: 'refs/pull/1/merge' });
  assert.equal(pr.jobs['docs'].steps.find(s => s.name === 'Upload Pages artifact').outcome, 'skipped');
  assert.equal(pr.jobs.pages.result, 'skipped');
  const push = simulateConfig(config, { event: 'push', ref: 'refs/heads/main' });
  assert.ok(push.artifacts['github-pages']);
  assert.equal(push.jobs.pages.result, 'success');
});

test('timestamp releases publish exactly the validated artifacts at the validated commit', t => {
  if (bashMajor < 4) return t.skip('timestamp release script needs bash >= 4');
  const config = { schemaVersion: 1, profile: 'latex-paper', options: { backend: 'danysk' }, release: { provider: 'timestamp', artifact: 'project_pdfs' }, branches: { stable: ['master'] } };
  const gh = 'case "$*" in *runs/*) echo 2026-12-04T10:00:00Z;; "release view"*|*git/ref/tags*) exit 1;; "release create"*) exit 0;; *) exit 2;; esac';
  const run = simulateConfig(config, { event: 'push', ref: 'refs/heads/master', commands: { gh, date: 'echo 2026.12.04-10-00-00' } });
  assert.deepEqual(run.artifacts.project_pdfs, ['main.pdf']);
  const create = run.calls.find(c => c.startsWith('gh release create'));
  assert.match(create, /^gh release create 2026\.12\.04-10-00-00-1234 \S+\/main\.pdf --target a{40} /);
});

test('LaTeX discovery fails when the compiler reports no documents', () => {
  const config = { schemaVersion: 1, profile: 'latex-paper', options: { backend: 'danysk' } };
  const run = simulateConfig(config, { actions: { 'DanySK/compile-latex-action': () => undefined } });
  assert.equal(run.jobs['gate'].result, 'failure');
});

test('grouped Gradle suites run through the backend action and report each outcome', () => {
  const config = { schemaVersion: 1, profile: 'kotlin-jvm', options: { os: ['ubuntu-latest'], retryAttempts: 1, java: { versions: ['17', '21'], strategy: 'toolchains', taskMap: { 'temurin:17': ['test17'], 'temurin:21': ['test21'] } }, tasks: { build: [], check: [], lint: [] } } };
  const gradlew = '#!/usr/bin/env bash\nprintf "gradlew %s\\n" "$*" >> "$SIM_LOG"\n[[ "$*" != *test17* ]]\n';
  const run = simulateConfig(config, { files: { gradlew } });
  assert.match(run.jobs.gate.summary, /\| Ubuntu 26\.04 \| ❌ \| ✅ \|/);
  assert.equal(run.jobs['test-ubuntu'].result, 'failure');
  assert.equal(run.jobs['gate'].result, 'failure');
});

test('tag pushes do not re-run validation; stable branch pushes and pull requests do', () => {
  const config = python({ release: { provider: 'semantic-release' } });
  assert.equal(simulateConfig(config, { event: 'push', ref: 'refs/tags/v1.2.3' }).triggered, false);
  assert.equal(simulateConfig(config, { event: 'push', ref: 'refs/heads/master' }).triggered, true);
  assert.equal(simulateConfig(config, { event: 'pull_request', ref: 'refs/pull/7/merge' }).triggered, true);
});

test('branches.push limits push validation, so same-repository pull requests validate once', () => {
  const config = python({ pullRequests: 'all', branches: { stable: ['main'], push: ['main', 'release/**'] }, release: { provider: 'semantic-release' } });
  assert.equal(simulateConfig(config, { event: 'push', ref: 'refs/heads/feature/a' }).triggered, false);
  assert.equal(simulateConfig(config, { event: 'push', ref: 'refs/heads/release/1.x' }).triggered, true);
  const stable = simulateConfig(config, { event: 'push', ref: 'refs/heads/main' });
  assert.equal(stable.jobs.release.result, 'success');
  assert.equal(simulateConfig(config, { event: 'pull_request', ref: 'refs/pull/7/merge' }).triggered, true);
  assert.throws(() => workflowOf(python({ pullRequests: 'all', branches: { stable: ['main'], push: ['develop'] } })), /stable branch main.*branches\.push/);
  assert.throws(() => workflowOf(python({ branches: { push: [] } })), /branches\.push/);
  assert.throws(() => workflowOf(python({ pullRequests: 'all', release: { provider: 'semantic-release', branches: ['beta'] }, branches: { push: ['main', 'master'] } })), /release branch beta/);
});

test('latexmk documents can enforce a page limit read from the TeX log', () => {
  const config = { schemaVersion: 1, profile: 'latex-paper', execution: { strategy: 'parallel' }, options: { backend: 'latexmk', documents: [{ id: 'short', root: 'main.tex', maxPages: 12 }, { id: 'long', root: 'main.tex', maxPages: 11 }, { id: 'free', root: 'main.tex' }] } };
  // TeX hard-wraps log lines, which may split the page count.
  const latexmk = 'for a in "$@"; do case "$a" in -outdir=*) d="${a#-outdir=}"; j="${d##*/}"; mkdir -p "$d"; echo pdf > "$d/$j.pdf"; printf \'Output written on %s (1\\n2 pages, 34567 bytes).\\n\' "$d/$j.pdf" > "$d/$j.log";; esac; done';
  const run = simulateConfig(config, { commands: { latexmk } });
  const r = results(run);
  assert.equal(r['build-short'], 'success', failureLog(run));
  assert.equal(r['build-long'], 'failure');
  assert.equal(r['build-free'], 'success');
  assert.match(failureLog(run), /long has 12 pages; the limit is 11/);
  assert.ok(run.artifacts.project_long_pdfs, 'the oversized PDF is still uploaded for inspection');
  assert.throws(() => workflowOf({ ...config, options: { backend: 'latexmk', documents: [{ id: 'x', root: 'main.tex', maxPages: 0 }] } }), /maxPages/);
});

test('timestamp releases can publish several validated artifacts and reject clashing file names', t => {
  if (bashMajor < 4) return t.skip('timestamp release script needs bash >= 4');
  const latexmk = 'for a in "$@"; do case "$a" in -outdir=*) d="${a#-outdir=}";; esac; done; root="${!#}"; mkdir -p "$d"; echo pdf > "$d/${root%.tex}.pdf"; echo "Output written on x (1 page, 9 bytes)." > "$d/${root%.tex}.log"';
  const gh = 'case "$*" in *runs/*) echo 2026-12-04T10:00:00Z;; "release view"*|*git/ref/tags*) exit 1;; "release create"*) exit 0;; *) exit 2;; esac';
  const release = { provider: 'timestamp', artifact: ['project_paper_pdfs', 'project_slides_pdfs'] };
  const config = documents => ({ schemaVersion: 1, profile: 'latex-paper', options: { backend: 'latexmk', documents }, release, branches: { stable: ['master'] } });
  const push = c => simulateConfig(c, { event: 'push', ref: 'refs/heads/master', files: { 'paper.tex': '', 'slides.tex': '' }, commands: { latexmk, gh, date: 'echo 2026.12.04-10-00-00' } });
  const ok = push(config([{ id: 'paper', root: 'paper.tex' }, { id: 'slides', root: 'slides.tex' }]));
  assert.equal(ok.jobs.release.result, 'success', failureLog(ok));
  const create = ok.calls.find(c => c.startsWith('gh release create'));
  assert.match(create, /\/paper\.pdf \S+\/slides\.pdf --target/);
  const part = path => ({ profile: 'latex-paper', path, options: { documents: [{ id: 'main', root: 'main.tex' }] } });
  const clash = simulateConfig({ schemaVersion: 1, components: { one: part('one'), two: part('two') }, release: { provider: 'timestamp', artifact: ['one_main_pdfs', 'two_main_pdfs'] }, branches: { stable: ['master'] } },
    { event: 'push', ref: 'refs/heads/master', files: { 'one/main.tex': '', 'two/main.tex': '' }, commands: { latexmk, gh, date: 'echo 2026.12.04-10-00-00' } });
  assert.equal(clash.jobs.release.result, 'failure');
  assert.match(failureLog(clash), /Duplicate release asset basename: main\.pdf/);
  assert.throws(() => workflowOf(config([{ id: 'paper', root: 'paper.tex' }])), /Unknown release artifact: project_slides_pdfs/);
  assert.throws(() => workflowOf({ ...config([{ id: 'paper', root: 'paper.tex' }]), release: { ...release, artifact: [] } }), /release artifact/);
});

test('DanySK LaTeX discovery frees runner disk space before pulling the TeX Live image', () => {
  const files = generateFiles({ schemaVersion: 1, profile: 'latex-presentation', options: { backend: 'danysk' } });
  const steps = Object.values(parse(files['.github/workflows/ci.yml']).jobs).find(j => j.steps?.some(s => s.uses?.startsWith('DanySK/compile-latex-action@'))).steps;
  // Long commands live in scripts: read a step's command through its script.
  const command = s => files[/^bash (\.github\/scripts\/\S+)$/.exec(s.run ?? '')?.[1]] ?? s.run ?? '';
  const compile = steps.findIndex(s => s.uses?.startsWith('DanySK/compile-latex-action@'));
  const cleanup = steps.findIndex(s => /sudo rm -rf .*\/android/.test(command(s)));
  assert.ok(cleanup >= 0 && cleanup < compile, 'a disk cleanup step precedes the compilation');
  const run = simulateConfig({ schemaVersion: 1, profile: 'latex-presentation', options: { backend: 'danysk' } });
  assert.ok(run.calls.some(c => c.startsWith('sudo rm -rf')), 'the cleanup runs through sudo');
});
