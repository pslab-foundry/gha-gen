// The explorer's browser logic that needs no DOM: the schema form, the view maths and the labels.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { best, blockOf, field, fit, label, parse, resolve, shapeOf, highlight, highlightBash, scriptsIn, summary, wheelZoom, zoomAt } from '../dist/internal/ui/logic.js';

const schema = JSON.parse(readFileSync(new URL('../schemas/config.schema.json', import.meta.url), 'utf8'));
const prop = (...path) => path.reduce((s, k) => resolve(schema, s).properties[k], schema);

test('references resolve through $defs', () => {
  assert.equal(resolve(schema, { $ref: '#/$defs/strings' }).type, 'array');
  assert.deepEqual(resolve(schema, undefined), {});
});

test('a choice of shapes picks the one the value fits, and none without a value', () => {
  assert.equal(shapeOf(schema, prop('release'), { provider: 'semantic-release', managed: true }).properties.managed.const, true);
  assert.equal(shapeOf(schema, prop('release'), { provider: 'timestamp', artifact: 'x' }).properties.provider.const, 'timestamp');
  assert.equal(shapeOf(schema, prop('renovate'), true).type, 'boolean');
  assert.deepEqual(shapeOf(schema, prop('release'), undefined), {});
});

test('unset keys show their defaults, references keeping the defaults written beside them', () => {
  const strategy = field(schema, prop('execution', 'strategy'), undefined, false);
  assert.equal(strategy.type, 'enum');
  assert.equal(strategy.shown, 'by-runtime');
  const stable = field(schema, prop('branches', 'stable'), undefined, false);
  assert.equal(stable.type, 'list');
  assert.deepEqual(stable.shown, ['master', 'main']);
  assert.equal(field(schema, prop('mergeQueue'), undefined, false).type, 'boolean');
  assert.equal(field(schema, prop('execution'), undefined, false).type, 'group');
  assert.equal(field(schema, prop('release'), undefined, false).type, 'unset', 'no shape to offer without a provider');
  assert.equal(field(schema, prop('renovate'), undefined, false).type, 'boolean');
  assert.match(field(schema, prop('branches', 'push'), undefined, false).description, /Branch globs/);
});

test('values without a schema, like ecosystem options, are typed by what they hold', () => {
  assert.equal(field(schema, {}, 'x', true).type, 'text');
  assert.equal(field(schema, {}, 3, true).type, 'number');
  assert.equal(field(schema, {}, ['ubuntu-latest', 'windows-latest'], true).type, 'list');
  assert.equal(field(schema, {}, ['echo hello,world'], true).type, 'group', 'elements holding commas are edited one by one, not split');
  assert.equal(field(schema, prop('branches', 'stable'), ['a,b'], true).type, 'group');
  assert.equal(field(schema, {}, { versions: ['17'] }, true).type, 'group');
  assert.equal(field(schema, {}, [{ uses: 'a' }], true).type, 'group');
});

test('inputs parse to values, and emptied inputs unset their key', () => {
  assert.deepEqual(parse('list', 'a, b,,'), { value: ['a', 'b'] });
  assert.deepEqual(parse('list', ' '), { delete: true });
  assert.deepEqual(parse('number', '5'), { value: 5 });
  assert.deepEqual(parse('number', ''), { delete: true });
  assert.deepEqual(parse('text', ' x '), { value: 'x' });
  assert.deepEqual(parse('boolean', false), { value: false });
  assert.deepEqual(parse('enum', ''), { delete: true });
});

test('zooming keeps the point under the pointer still, within bounds', () => {
  const view = zoomAt({ x: 10, y: 20, k: 1 }, 110, 220, 2);
  assert.deepEqual(view, { x: -90, y: -180, k: 2 });
  assert.equal(zoomAt({ x: 0, y: 0, k: 1 }, 0, 0, 100).k, 4);
  assert.equal(zoomAt({ x: 0, y: 0, k: 1 }, 0, 0, 0).k, 0.08);
});

test('fitting centres the graph without enlarging it past 125%', () => {
  const small = fit(100, 100, { width: 1000, height: 800 });
  assert.equal(small.k, 1.25);
  assert.equal(small.x, (1000 - 125) / 2);
  const large = fit(2000, 400, { width: 1048, height: 800 });
  assert.equal(large.k, 0.5);
  assert.equal(large.x, 24);
});

test('wheel zooming is gentle and bounded, whatever the wheel reports', () => {
  assert.equal(wheelZoom(-1000, 0), Math.exp(0.4));
  assert.equal(wheelZoom(1, 1), Math.exp(-0.2), 'line deltas count as 20 pixels');
  assert.ok(wheelZoom(10, 0) < 1);
});

test('SVG elements map to the blocks they draw', () => {
  const ids = ['job_ci__build', 'job_ci__build__s0', 'wf_ci__Test'];
  assert.equal(blockOf('flowchart-job_ci__build-12', ids), 'job_ci__build');
  assert.equal(blockOf('flowchart-job_ci__build__s0-3', ids), 'job_ci__build__s0');
  assert.equal(blockOf('wf_ci__Test', ids), 'wf_ci__Test');
  assert.equal(blockOf('graph3-wf_ci__Test-cluster', ids), 'wf_ci__Test', 'the longest id contained');
  assert.equal(blockOf('flowchart-unknown-1', ids), undefined);
});

test('block titles drop the hint of what opening them shows', () => {
  assert.equal(label('⚙️ Build\n Ubuntu 26.04 \n▸ 6 steps\n'), '⚙️ Build · Ubuntu 26.04');
});

test('the strategy table marks the fewest jobs, runners and waves', () => {
  const compare = { parallel: { jobs: 15, runners: 15, waves: 3, widest: 12 }, matrix: { jobs: 7, runners: 15, waves: 3, widest: 12 }, broken: { error: 'x' } };
  assert.deepEqual(best(compare), { jobs: 7, runners: 15, waves: 3 });
  assert.equal(summary(compare.matrix), '7 jobs · 15 runners · 3 waves · 12 in the widest wave');
});

test('YAML is highlighted, with run blocks as Bash, and its text is escaped and kept whole', () => {
  const text = [
    '# CI <job>',
    'name: "Build & test"',
    'timeout-minutes: 30',
    'if: ${{ github.event_name == \'push\' }}',
    'steps:',
    '  - run: |',
    '      # set up',
    '      if [ -n "$TOKEN" ]; then echo ${HOME} \'x\'; fi',
    '    env: {CI: true}',
    '  - with:',
    '      script: |',
    '        not bash: $X',
  ].join('\n');
  const html = highlight(text);
  const strip = h => h.replaceAll(/<[^>]+>/g, '').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&');
  assert.equal(strip(html), text, 'only markup is added');
  assert.doesNotMatch(html, /<job>/, 'text is escaped');
  for (const [kind, token] of [
    ['comment', '# CI &lt;job&gt;'], ['key', 'name'], ['string', '"Build &amp; test"'], ['literal', '30'], ['expr', '${{ github.event_name == \'push\' }}'],
    ['key', 'run'], ['comment', '# set up'], ['keyword', 'if'], ['string', '"$TOKEN"'], ['variable', '${HOME}'], ['string', '\'x\''], ['keyword', 'fi'],
    ['key', 'env'], ['literal', 'true'], ['key', 'script'],
  ]) assert.ok(html.includes(`<span class="hl-${kind}">${token}</span>`), `${kind}: ${token}`);
  assert.ok(html.includes('hl-key">env</span>'), 'the block ends where its indentation does');
  assert.doesNotMatch(html, /hl-variable">\$X/, 'only run blocks are Bash');
  assert.doesNotMatch(highlight('platform: Ubuntu 26.04'), /hl-literal/, 'numbers inside text are text');
  assert.match(highlight('v: [22, 24]\n- 3'), /\[<span class="hl-literal">22<\/span>, <span class="hl-literal">24<\/span>\][^]*- <span class="hl-literal">3</);
  assert.match(highlight('  - run: bash x.sh "$A" # go'), /hl-key">run<\/span>: bash x\.sh <span class="hl-string">"\$A"<\/span> <span class="hl-comment"># go/, 'one-line commands are Bash too');
  assert.ok(html.includes('<span class="hl-block">        not bash: $X</span>'), 'other block scalars are text');
});

test('the scripts a block runs are found by their paths, once each, and coloured as Bash', () => {
  const scripts = { '.github/scripts/a.sh': 'echo "$A"', '.github/scripts/b.sh': 'exit 0' };
  const yaml = 'steps:\n  - run: bash .github/scripts/a.sh\n  - run: bash .github/scripts/a.sh x\n  - run: bash .github/scripts/missing.sh';
  assert.deepEqual(scriptsIn(yaml, scripts), [['.github/scripts/a.sh', 'echo "$A"']]);
  const generated = { '.github/scripts/gha-gen/report-task.sh': 'exit 0' };
  assert.deepEqual(scriptsIn('run: bash .github/scripts/gha-gen/report-task.sh', generated), Object.entries(generated));
  assert.deepEqual(scriptsIn('run: echo', scripts), []);
  assert.equal(highlightBash('#!/bin/sh\nif [ -n "$X" ]; then\n  cat <a>\nfi'),
    '<span class="hl-comment">#!/bin/sh</span>\n<span class="hl-keyword">if</span> [ -n <span class="hl-string">"$X"</span> ]; <span class="hl-keyword">then</span>\n  cat &lt;a&gt;\n<span class="hl-keyword">fi</span>');
});
