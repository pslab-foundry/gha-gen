// Structured per-task reports: every validation job uploads one JSON record per logical task,
// and the gate merges them into a task-level digest.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compile, generateFiles } from '../dist/api/index.js';
import { simulateGenerated } from './support/simulator.mjs';

const python = { schemaVersion: 1, profile: 'python-uv', options: { os: ['ubuntu-latest'], versions: ['3.11', '3.12'], coverage: false } };
const run = (config, options = {}) => simulateGenerated(generateFiles(config), { files: { gradlew: '#!/usr/bin/env bash\n[[ "$*" != *test17* ]]\n' }, ...options });

test('every validation job uploads its task reports, even after failures', () => {
  const r = run(python, { commands: { uv: 'case "$*" in *"--python 3.11"*"poe test"*) exit 1;; esac' } });
  assert.equal(r.jobs['test-ubuntu'].result, 'failure');
  // Named after the job's first task, so matrix cells upload distinct artifacts.
  const records = r.artifacts['gha-gen-reports-test.ubuntu.py3.11'];
  assert.deepEqual(records.sort(), ['test.ubuntu.py3.11.json', 'test.ubuntu.py3.12.json']);
  assert.deepEqual(r.artifacts['gha-gen-reports-build'], ['build.json']);
  for (const [id, j] of Object.entries(compile(python).workflow.jobs)) {
    const upload = j.steps.find(s => s.name === 'Upload reports');
    if (id !== 'gate') assert.equal(upload?.if, '!cancelled()', id);
    else assert.equal(upload, undefined, id);
  }
});

test('the gate digest shows every logical task in its stage grid', () => {
  const r = run(python, { commands: { uv: 'case "$*" in *"--python 3.11"*"poe test"*) exit 1;; esac' } });
  const summary = r.jobs['gate'].summary;
  assert.match(summary, /^\*\*Build\*\* ✅$/m);
  assert.match(summary, /^\| +\| Python 3\.11 \| Python 3\.12 \|$/m);
  assert.match(summary, /^\| Ubuntu 26\.04 \| ❌ \| ✅ \|$/m);
  assert.equal(r.jobs['gate'].result, 'failure');
});

test('grouped Gradle suites report each task individually', () => {
  const config = { schemaVersion: 1, profile: 'kotlin-jvm', options: { os: ['ubuntu-latest'], retryAttempts: 1, java: { versions: ['17', '21'], strategy: 'toolchains', taskMap: { 'temurin:17': ['test17'], 'temurin:21': ['test21'] } }, tasks: { build: [], check: [], lint: [] } } };
  const summary = run(config).jobs['gate'].summary;
  assert.match(summary, /^\| +\| Java 17 \| Java 21 \|$/m);
  assert.match(summary, /^\| Ubuntu 26\.04 \| ❌ \| ✅ \|$/m);
});

test('a run without task reports (ignored-only push) still passes the gate', () => {
  const config = { ...python, changes: { ignore: ['README.md'] } };
  const compare = `echo '${JSON.stringify({ status: 'ahead', files: [{ filename: 'README.md' }] })}'`;
  const r = run(config, { event: 'push', commands: { gh: compare } });
  assert.equal(r.jobs['gate'].result, 'success');
  assert.doesNotMatch(r.jobs['gate'].summary, /^\|/m, 'no task grid without task records');
});

// A pytest stand-in: writes a JUnit file where PYTEST_ADDOPTS asks for one; 3.12 has one failing case.
const pytest = `case "$*" in *poe\\ test*) ;; *) exit 0;; esac
for a in $PYTEST_ADDOPTS; do case "$a" in --junitxml=*) f="\${a#--junitxml=}";; esac; done
[ -n "$f" ] || exit 0
mkdir -p "$(dirname "$f")"
case "$*" in *3.12*) fail='<testcase name="b"><failure message="x"/></testcase>'; code=1;; *) fail='<testcase name="b"/>'; code=0;; esac
printf '<testsuite><testcase name="a"/>%s<testcase name="c"><skipped/></testcase></testsuite>' "$fail" > "$f"
exit $code`;

test('JUnit results are collected per task, uploaded with the reports and counted in the gate digest', () => {
  const r = run(python, { commands: { uv: pytest } });
  const files = Object.entries(r.artifacts).filter(([k]) => k.startsWith('gha-gen-reports-')).flatMap(([, v]) => v);
  assert.ok(files.some(f => /^test\.ubuntu\.py3\.11\.junit\/.+\.xml$/.test(f)), files.join());
  assert.ok(files.some(f => /^test\.ubuntu\.py3\.12\.junit\/.+\.xml$/.test(f)), files.join());
  assert.ok(!files.some(f => f.startsWith('build.junit/')), 'static checks report no tests');
  const summary = r.jobs['gate'].summary;
  // Cells count passed tests out of those run (skipped tests are left out).
  assert.match(summary, /^\| Ubuntu 26\.04 \| ✅ 2\/2 \| ❌ 1\/2 \|$/m);
  assert.match(summary, /^\*\*Build\*\* ✅$/m);
});

test('grouped Gradle suites attribute JUnit files to the task that wrote them', () => {
  const config = { schemaVersion: 1, profile: 'kotlin-jvm', options: { os: ['ubuntu-latest'], retryAttempts: 1, java: { versions: ['17', '21'], strategy: 'toolchains', taskMap: { 'temurin:17': ['test17'], 'temurin:21': ['test21'] } }, tasks: { build: [], check: [], lint: [] } } };
  const gradlew = `#!/usr/bin/env bash
for t in "$@"; do case "$t" in test17|test21) mkdir -p "build/test-results/$t" && printf '<testsuite><testcase name="%s"/></testsuite>' "$t" > "build/test-results/$t/TEST-x.xml";; esac; done`;
  const r = run(config, { files: { gradlew } });
  const files = Object.entries(r.artifacts).filter(([k]) => k.startsWith('gha-gen-reports-')).flatMap(([, v]) => v);
  assert.equal(files.filter(f => f.endsWith('.xml')).length, 2, files.join());
  assert.ok(files.some(f => f.startsWith('test.ubuntu.java17.junit/')), files.join());
  assert.ok(files.some(f => f.startsWith('test.ubuntu.java21.junit/')), files.join());
  assert.match(r.jobs['gate'].summary, /^\| Ubuntu 26\.04 \| ✅ 1\/1 \| ✅ 1\/1 \|$/m);
});
