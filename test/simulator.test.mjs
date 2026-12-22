// Specifies the local GitHub Actions simulator used to test generated workflows behaviourally.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, interpolate, simulate } from './support/simulator.mjs';

test('expressions follow GitHub semantics for literals, comparison and logical operators', () => {
  const ctx = { github: { event_name: 'push', ref: 'refs/heads/main' }, needs: { a: { result: 'success', outputs: { run: 'true' } } } };
  assert.equal(evaluate("github.event_name == 'push'", ctx), true);
  assert.equal(evaluate("'ABC' == 'abc'", ctx), true, 'string comparison ignores case');
  assert.equal(evaluate("1 == '1'", ctx), true, 'mixed types compare as numbers');
  assert.equal(evaluate("needs.a.outputs.run == 'true' && (github.ref == 'refs/heads/main' || github.ref == 'refs/heads/master')", ctx), true);
  assert.equal(evaluate("needs.missing.result == 'success'", ctx), false);
  assert.equal(evaluate("false && 'x' || 'y'", ctx), 'y');
  assert.equal(evaluate('!(1 == 2)', ctx), true);
  assert.equal(evaluate("contains('hello', 'ELL') && startsWith(github.ref, 'refs/') && endsWith('a.yml', '.YML')", ctx), true);
  assert.equal(evaluate("format('{0}-{1}', 'a', 2)", ctx), 'a-2');
  assert.deepEqual(JSON.parse(evaluate('toJSON(needs)', ctx)), ctx.needs);
  assert.equal(evaluate("github['event_name']", ctx), 'push');
  assert.throws(() => evaluate("github.event_name = 'push'", ctx), /expression/i);
  assert.throws(() => evaluate('unknownFunction()', ctx), /function/i);
  assert.equal(interpolate('ref=${{ github.ref }}, n=${{ 1 }}', ctx), 'ref=refs/heads/main, n=1');
});

const wf = jobs => `name: t\non: {push: {}}\njobs:\n${jobs}`;

test('jobs run in dependency order, propagate outputs and skip dependents of failures', () => {
  const r = simulate(wf(`
  produce:
    runs-on: ubuntu-latest
    outputs: {value: '\${{ steps.out.outputs.value }}'}
    steps:
      - {id: out, run: 'echo "value=42" >> "$GITHUB_OUTPUT"'}
  consume:
    runs-on: ubuntu-latest
    needs: [produce]
    steps:
      - {run: '[ "\${{ needs.produce.outputs.value }}" = 42 ]'}
  broken:
    runs-on: ubuntu-latest
    steps: [{run: 'exit 3'}]
  dependent:
    runs-on: ubuntu-latest
    needs: [broken]
    steps: [{run: 'true'}]
  finally:
    runs-on: ubuntu-latest
    needs: [dependent, consume]
    if: always()
    steps: [{run: 'echo "$NEEDS" > /dev/null', env: {NEEDS: '\${{ toJSON(needs) }}'}}]
`), { event: 'push' });
  assert.equal(r.jobs.produce.result, 'success');
  assert.equal(r.jobs.produce.outputs.value, '42');
  assert.equal(r.jobs.consume.result, 'success');
  assert.equal(r.jobs.broken.result, 'failure');
  assert.equal(r.jobs.dependent.result, 'skipped');
  assert.equal(r.jobs.finally.result, 'success');
});

test('steps honour conditions, continue-on-error, environment files and working directories', () => {
  const r = simulate(wf(`
  job:
    runs-on: ubuntu-latest
    steps:
      - {id: env, run: 'echo "SHARED=from-env-file" >> "$GITHUB_ENV"'}
      - {id: dir, run: 'test "$(basename "$PWD")" = sub && test "$SHARED" = from-env-file', working-directory: sub}
      - {id: soft, run: 'exit 1', continue-on-error: true}
      - {id: after_soft, run: 'true'}
      - {id: hard, run: 'exit 1'}
      - {id: skipped, run: 'true'}
      - {id: cleanup, if: '!cancelled()', run: 'echo "\${{ steps.hard.outcome }}" >> "$GITHUB_STEP_SUMMARY"'}
      - {id: on_failure, if: 'failure()', run: 'true'}
`), { event: 'push', files: { 'sub/.keep': '' } });
  const step = Object.fromEntries(r.jobs.job.steps.map(s => [s.id, s]));
  assert.equal(step.dir.outcome, 'success');
  assert.equal(step.soft.outcome, 'failure');
  assert.equal(step.soft.conclusion, 'success');
  assert.equal(step.after_soft.outcome, 'success');
  assert.equal(step.hard.outcome, 'failure');
  assert.equal(step.skipped.outcome, 'skipped');
  assert.equal(step.cleanup.outcome, 'success');
  assert.equal(step.on_failure.outcome, 'success');
  assert.equal(r.jobs.job.summary.trim(), 'failure');
  assert.equal(r.jobs.job.result, 'failure');
});

test('actions are emulated by handlers; command stubs are placed on PATH and logged', () => {
  const seen = [];
  const r = simulate(wf(`
  job:
    runs-on: ubuntu-latest
    steps:
      - {id: act, uses: 'owner/action@v1', with: {greeting: 'hi \${{ github.event_name }}'}}
      - {run: 'tool --flag "\${{ steps.act.outputs.answer }}"'}
      - {uses: 'owner/unknown@v1'}
`), {
    event: 'push',
    actions: { 'owner/action': step => { seen.push(step.with.greeting); return { outputs: { answer: '42' } }; } },
    commands: { tool: 'exit 0' },
  });
  assert.deepEqual(seen, ['hi push']);
  assert.equal(r.jobs.job.result, 'failure', 'unknown actions fail loudly rather than pass silently');
  assert.deepEqual(r.calls, ['tool --flag 42']);
});

test('artifacts uploaded by one job can be downloaded by a dependent job', () => {
  const r = simulate(wf(`
  build:
    runs-on: ubuntu-latest
    steps:
      - {run: 'mkdir -p out && echo pdf > out/a.pdf'}
      - {uses: 'actions/upload-artifact@v7', with: {name: docs, path: 'out/*.pdf', if-no-files-found: error}}
      - {uses: 'actions/upload-artifact@v7', with: {name: none, path: 'missing/*.pdf', if-no-files-found: error}, continue-on-error: true, id: missing}
  publish:
    runs-on: ubuntu-latest
    needs: [build]
    if: always()
    steps:
      - {uses: 'actions/download-artifact@v8', with: {name: docs, path: '\${{ runner.temp }}/assets'}}
      - {run: 'test "$(cat "$RUNNER_TEMP/assets/out/a.pdf")" = pdf || test "$(cat "$RUNNER_TEMP/assets/a.pdf")" = pdf'}
`), { event: 'push' });
  assert.deepEqual(Object.keys(r.artifacts), ['docs']);
  assert.equal(r.jobs.build.steps.find(s => s.id === 'missing').outcome, 'failure');
  assert.equal(r.jobs.publish.result, 'success');
});

test('runs only for events and refs selected by the workflow triggers', () => {
  const text = 'name: t\non:\n  push: {branches: [\'**\']}\n  pull_request: {}\njobs:\n  j: {runs-on: u, steps: [{run: \'true\'}]}\n';
  assert.equal(simulate(text, { event: 'push', ref: 'refs/heads/feature/x' }).triggered, true);
  assert.equal(simulate(text, { event: 'push', ref: 'refs/tags/v1.0.0' }).triggered, false);
  assert.deepEqual(simulate(text, { event: 'push', ref: 'refs/tags/v1.0.0' }).jobs, {});
  assert.equal(simulate(text, { event: 'pull_request', ref: 'refs/pull/1/merge' }).triggered, true);
  assert.equal(simulate(text, { event: 'schedule' }).triggered, false);
  const tags = 'name: t\non: {push: {tags: [\'v*\'], branches-ignore: [\'wip/*\']}}\njobs:\n  j: {runs-on: u, steps: [{run: \'true\'}]}\n';
  assert.equal(simulate(tags, { event: 'push', ref: 'refs/tags/v2' }).triggered, true);
  assert.equal(simulate(tags, { event: 'push', ref: 'refs/heads/wip/a' }).triggered, false);
  assert.equal(simulate(tags, { event: 'push', ref: 'refs/heads/wip/a/b' }).triggered, true, '* does not cross /');
});

test('artifacts can be downloaded by pattern, merged or into per-artifact directories', () => {
  const text = wf(`
  a:
    runs-on: u
    steps:
      - {run: 'mkdir r && echo 1 > r/a.json'}
      - {uses: 'actions/upload-artifact@v7', with: {name: rep-a, path: r}}
  b:
    runs-on: u
    steps:
      - {run: 'mkdir r && echo 2 > r/b.json'}
      - {uses: 'actions/upload-artifact@v7', with: {name: rep-b, path: r}}
  gate:
    runs-on: u
    needs: [a, b]
    steps:
      - {uses: 'actions/download-artifact@v8', with: {pattern: 'rep-*', merge-multiple: true, path: merged}}
      - {uses: 'actions/download-artifact@v8', with: {pattern: 'rep-*', path: split}}
      - {uses: 'actions/download-artifact@v8', with: {pattern: 'none-*', path: none}}
      - {run: 'test -f merged/a.json && test -f merged/b.json && test -f split/rep-a/a.json && test -f split/rep-b/b.json'}
`);
  const r = simulate(text, { event: 'push' });
  assert.equal(r.jobs.gate.result, 'success', r.jobs.gate.steps.map(s => s.log).join('\n'));
});
