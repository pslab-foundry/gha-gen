// Structured per-task reports: every validation job uploads one JSON record per logical task,
// and the gate merges them into a task-level digest.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compile, generateFiles } from '../dist/api/index.js';
import { simulate, simulateGenerated } from './support/simulator.mjs';

const python = { schemaVersion: 1, profile: 'python-uv', options: { os: ['ubuntu-latest'], versions: ['3.11', '3.12'], coverage: false } };
const run = (config, options = {}) => simulateGenerated(generateFiles(config), { files: { gradlew: '#!/usr/bin/env bash\n[[ "$*" != *test17* ]]\n' }, ...options });

test('every validation job uploads its task reports, even after failures', () => {
  const r = run(python, { commands: { uv: 'case "$*" in *"3.11 poe test"*) exit 1;; esac' } });
  const job = Object.keys(r.jobs).find(id => id.startsWith('project_'));
  assert.equal(r.jobs[job].result, 'failure');
  const records = r.artifacts[`gha-gen-reports-${job}`];
  assert.deepEqual(records.sort(), ['project_check.json', 'project_test_ubuntu-latest_3_11.json', 'project_test_ubuntu-latest_3_12.json']);
  for (const [id, j] of Object.entries(compile(python).workflow.jobs)) {
    const upload = j.steps.find(s => s.name === 'Upload task reports');
    if (id.startsWith('project_')) assert.equal(upload?.if, '!cancelled()', id);
    else assert.equal(upload, undefined, id);
  }
});

test('the gate digest lists every logical task with its job and result', () => {
  const r = run(python, { commands: { uv: 'case "$*" in *"3.11 poe test"*) exit 1;; esac' } });
  const summary = r.jobs['ci-gate'].summary;
  assert.match(summary, /\| Task \| Job \| Result \|/);
  assert.match(summary, /\| project_check \| project_ubuntu-latest \| success \|/);
  assert.match(summary, /\| project_test_ubuntu-latest_3_11 \| project_ubuntu-latest \| failure \|/);
  assert.match(summary, /\| project_test_ubuntu-latest_3_12 \| project_ubuntu-latest \| success \|/);
  assert.equal(r.jobs['ci-gate'].result, 'failure');
});

test('grouped Gradle suites report each task individually', () => {
  const config = { schemaVersion: 1, profile: 'kotlin-jvm', options: { os: ['ubuntu-latest'], retryAttempts: 1, java: { versions: ['17', '21'], strategy: 'toolchains', taskMap: { 'temurin:17': ['test17'], 'temurin:21': ['test21'] } }, tasks: { build: [], check: [], lint: [] } } };
  const summary = run(config).jobs['ci-gate'].summary;
  assert.match(summary, /\| project_jvm_ubuntu-latest_temurin_17 \| \S+ \| failure \|/);
  assert.match(summary, /\| project_jvm_ubuntu-latest_temurin_21 \| \S+ \| success \|/);
});

test('a run without task reports (ignored-only push) still passes the gate', () => {
  const config = { ...python, changes: { ignore: ['README.md'] } };
  const compare = `echo '${JSON.stringify({ status: 'ahead', files: [{ filename: 'README.md' }] })}'`;
  const r = run(config, { event: 'push', commands: { gh: compare } });
  assert.equal(r.jobs['ci-gate'].result, 'success');
  assert.doesNotMatch(r.jobs['ci-gate'].summary, /\| Task \|/);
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
  const job = Object.keys(r.jobs).find(id => id.startsWith('project_'));
  const files = r.artifacts[`gha-gen-reports-${job}`].sort();
  assert.ok(files.some(f => /^project_test_ubuntu-latest_3_11\.junit\/.+\.xml$/.test(f)), files.join());
  assert.ok(files.some(f => /^project_test_ubuntu-latest_3_12\.junit\/.+\.xml$/.test(f)), files.join());
  assert.ok(!files.some(f => f.startsWith('project_check.junit/')), 'static checks report no tests');
  const summary = r.jobs['ci-gate'].summary;
  assert.match(summary, /\| Task \| Job \| Result \| Tests \|/);
  assert.match(summary, /\| project_test_ubuntu-latest_3_11 \| \S+ \| success \| 2 passed, 0 failed, 1 skipped \|/);
  assert.match(summary, /\| project_test_ubuntu-latest_3_12 \| \S+ \| failure \| 1 passed, 1 failed, 1 skipped \|/);
  assert.match(summary, /\| project_check \| \S+ \| success \|  \|/);
});

test('grouped Gradle suites attribute JUnit files to the task that wrote them', () => {
  const config = { schemaVersion: 1, profile: 'kotlin-jvm', options: { os: ['ubuntu-latest'], retryAttempts: 1, java: { versions: ['17', '21'], strategy: 'toolchains', taskMap: { 'temurin:17': ['test17'], 'temurin:21': ['test21'] } }, tasks: { build: [], check: [], lint: [] } } };
  const gradlew = `#!/usr/bin/env bash
for t in "$@"; do case "$t" in test17|test21) mkdir -p "build/test-results/$t" && printf '<testsuite><testcase name="%s"/></testsuite>' "$t" > "build/test-results/$t/TEST-x.xml";; esac; done`;
  const r = run(config, { files: { gradlew } });
  const files = Object.entries(r.artifacts).filter(([k]) => k.startsWith('gha-gen-reports-')).flatMap(([, v]) => v);
  assert.equal(files.filter(f => f.endsWith('.xml')).length, 2, files.join());
  assert.ok(files.some(f => f.startsWith('project_jvm_ubuntu-latest_temurin_17.junit/')), files.join());
  assert.ok(files.some(f => f.startsWith('project_jvm_ubuntu-latest_temurin_21.junit/')), files.join());
  assert.match(r.jobs['ci-gate'].summary, /temurin_21 \| \S+ \| success \| 1 passed, 0 failed, 0 skipped \|/);
});
