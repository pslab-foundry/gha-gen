// End to end: the explorer in Chrome (driven by playwright-core), against `gha-gen ui` on a copy of examples/matrix.yaml.
// Mermaid loads from jsDelivr, so these tests need network access. Without Chrome they are skipped, except in CI.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, copyFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const cli = fileURLToPath(new URL('../../dist/cli.js', import.meta.url));
const example = fileURLToPath(new URL('../../examples/matrix.yaml', import.meta.url));
const browser = await chromium.launch({ channel: 'chrome', headless: true }).catch(e => {
  if (process.env.CI) throw e;
  return undefined;
});
const skip = browser ? false : 'Chrome is not installed';
after(() => browser?.close());

let server, root, url;
before(async () => {
  if (skip) return;
  root = mkdtempSync(join(tmpdir(), 'gha-gen-e2e-'));
  copyFileSync(example, join(root, 'gha.config.yaml'));
  server = spawn(process.execPath, [cli, 'ui', '--root', root, '--port', '0'], { stdio: ['ignore', 'pipe', 'inherit'] });
  url = await new Promise((resolve, reject) => {
    let out = '';
    server.stdout.on('data', d => {
      out += d;
      const m = /http:\/\/[^/\s]+\//.exec(out);
      if (m) resolve(m[0]);
    });
    server.on('exit', code => { reject(new Error(`ui exited with ${code}`)); });
  });
});
after(() => {
  server?.kill();
  if (root) rmSync(root, { recursive: true, force: true });
});

/** A fresh page on the explorer, with its errors collected, once the graph is drawn. */
async function open(t) {
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  t.after(() => context.close());
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(url);
  await page.waitForSelector('#viewport svg [data-block]', { timeout: 30_000 });
  return { page, errors };
}
const blocks = page => page.$$eval('#viewport [data-block]', es => es.map(e => e.dataset.block));
const status = page => page.textContent('#status');
const yaml = page => page.inputValue('#yaml');
/** Click a block near its top-left corner, where no inner block lies. */
async function click(page, block) {
  const box = await page.locator(`#viewport [data-block="${block}"]`).first().boundingBox();
  await page.mouse.click(box.x + 8, box.y + 8);
}
const settled = page => page.waitForFunction(() => !document.querySelector('#status')?.classList.contains('busy'));

test('the graph is drawn, with its parallelism and every strategy compared', { skip }, async t => {
  const { page, errors } = await open(t);
  assert.ok((await blocks(page)).includes('job_ci__test_jvm'));
  assert.equal(await status(page), '7 jobs · 15 runners · 3 waves · 8 in the widest wave');
  assert.deepEqual(await page.$$eval('#compare tbody tr td:first-child', tds => tds.map(td => td.textContent)), ['parallel', 'by-runtime', 'compact', 'matrix']);
  assert.equal(await page.textContent('#compare tr.current td'), 'matrix');
  assert.match(await page.textContent('#viewport'), /×4 in parallel/);
  assert.deepEqual(errors, []);
});

test('clicking a block opens or closes it by one level, alone, and shows its YAML', { skip }, async t => {
  const { page, errors } = await open(t);
  await click(page, 'wf_ci__Test');
  await page.waitForFunction(() => !document.querySelector('[data-block="job_ci__test_jvm"]'));
  const shown = await blocks(page);
  assert.ok(shown.includes('wf_ci__Test'), 'the stage stays, closed');
  assert.ok(shown.includes('job_ci__build_jvm'), 'other blocks stay as they were');
  assert.equal(await page.isVisible('#details'), true);
  assert.match(await page.textContent('#details-title'), /Test/);
  assert.match(await page.textContent('#details-yaml'), /runs-on/);
  await click(page, 'job_ci__build_jvm');
  await page.waitForSelector('[data-block="job_ci__build_jvm__s0"]');
  assert.equal((await blocks(page)).some(b => b.startsWith('job_ci__build_py__s')), false, 'other jobs stay closed');
  assert.deepEqual(errors, []);
});

test('dragging pans, ctrl+wheel zooms, and the panel hides and comes back', { skip }, async t => {
  const { page } = await open(t);
  const transform = () => page.$eval('#viewport', e => e.style.transform);
  const before = await transform();
  await page.mouse.move(700, 860);
  await page.mouse.down();
  await page.mouse.move(800, 800, { steps: 5 });
  await page.mouse.up();
  await page.waitForFunction(b => document.querySelector('#viewport').style.transform !== b, before);
  const scale = await page.inputValue('#scale').catch(() => page.textContent('#scale'));
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -200);
  await page.keyboard.up('Control');
  await page.waitForFunction(s => document.querySelector('#scale').value !== s, scale);
  await page.click('#toggle-side');
  assert.equal(await page.evaluate(() => document.body.classList.contains('hidden-side')), true);
  await page.keyboard.press('Backslash');
  assert.equal(await page.evaluate(() => document.body.classList.contains('hidden-side')), false);
});

test('strategies are tried from the table, and unset keys fall back to their defaults', { skip }, async t => {
  const { page, errors } = await open(t);
  await page.click('#compare tbody tr:has(td:text-is("parallel"))');
  await page.waitForFunction(() => document.querySelector('#status').textContent.startsWith('15 jobs'));
  assert.match(await yaml(page), /strategy: parallel/);
  await page.click('label:has([data-path="execution.strategy"]) button.reset');
  await settled(page);
  await page.waitForFunction(() => !/strategy:/.test(document.querySelector('#yaml').value));
  assert.equal(await page.textContent('#compare tr.current td'), 'by-runtime', 'the default strategy');
  await page.check('[data-path="mergeQueue"]');
  await page.waitForFunction(() => /mergeQueue: true/.test(document.querySelector('#yaml').value));
  assert.equal(readFileSync(join(root, 'gha.config.yaml'), 'utf8'), readFileSync(example, 'utf8'), 'what-if edits stay in the page');
  assert.deepEqual(errors, []);
});

test('without live redrawing, edits wait for Redraw; workflows regenerate without saving the configuration', { skip }, async t => {
  const { page, errors } = await open(t);
  await page.uncheck('#live');
  await page.selectOption('[data-path="execution.strategy"]', 'parallel');
  await page.waitForSelector('#stale:not([hidden])');
  assert.equal((await blocks(page)).includes('job_ci__test_jvm'), true, 'the old graph stays');
  await page.click('#stale-redraw');
  await page.waitForSelector('#stale', { state: 'hidden' });
  await page.uncheck('#with-config');
  await page.click('#regenerate');
  await page.waitForFunction(() => document.querySelector('#message').classList.contains('ok'));
  assert.match(await page.textContent('#message'), /Configuration not saved/);
  assert.ok(existsSync(join(root, '.github/workflows/ci.yml')));
  assert.equal(readFileSync(join(root, 'gha.config.yaml'), 'utf8'), readFileSync(example, 'utf8'));
  assert.deepEqual(errors, []);
});

test('the wheel scrolls the block details, not the graph', { skip }, async t => {
  const { page } = await open(t);
  await click(page, 'job_ci__test_jvm');
  await page.waitForSelector('#details:not([hidden])');
  await page.setViewportSize({ width: 1400, height: 400 });
  const before = await page.$eval('#viewport', e => e.style.transform);
  const box = await page.locator('#details-body').boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, 300);
  await page.waitForFunction(() => document.querySelector('#details-body').scrollTop > 0);
  assert.equal(await page.$eval('#viewport', e => e.style.transform), before);
});

test('form edits made before the server answers are all kept', { skip }, async t => {
  const { page, errors } = await open(t);
  await page.route('**/api/render', async route => {
    await new Promise(resolve => setTimeout(resolve, 400));
    await route.continue();
  });
  await page.check('[data-path="mergeQueue"]');
  await page.selectOption('[data-path="execution.strategy"]', 'parallel');
  await page.waitForFunction(() => /strategy: parallel/.test(document.querySelector('#yaml').value));
  await settled(page);
  assert.match(await yaml(page), /mergeQueue: true/);
  assert.deepEqual(errors, []);
});

test('a form edit on unparsable YAML keeps the draft and reports the error', { skip }, async t => {
  const { page } = await open(t);
  const draft = `${await yaml(page)}\noops: [\n`;
  await page.fill('#yaml', draft);
  await page.waitForFunction(() => document.querySelector('#status').classList.contains('error'));
  const answered = page.waitForResponse('**/api/render');
  await page.check('[data-path="mergeQueue"]');
  await answered;
  await settled(page);
  assert.equal(await yaml(page), draft);
  assert.match(await status(page), /⚠️/);
});

test('optional groups of keys can be unset from the form', { skip }, async t => {
  const { page } = await open(t);
  await page.click('#form summary:has-text("execution") button.reset');
  await page.waitForFunction(() => !/^execution:/m.test(document.querySelector('#yaml').value));
  assert.equal(await page.textContent('#compare tr.current td'), 'by-runtime');
});

test('YAML is coloured in the block details and in the editor, which still edits', { skip }, async t => {
  const { page } = await open(t);
  await click(page, 'job_ci__test_py');
  await page.waitForSelector('#details-yaml .hl-key');
  assert.ok(await page.$('#details-yaml .hl-expr'), 'expressions stand out, in commands too');
  assert.ok(await page.$('#yaml-colours .hl-key'), 'the editor is coloured');
  await page.click('#yaml');
  await page.$eval('#yaml', e => { e.setSelectionRange(e.value.length, e.value.length); });
  await page.keyboard.type('\n# typed here');
  await page.waitForSelector('#yaml-colours .hl-comment:text-is("# typed here")');
  assert.match(await yaml(page), /# typed here$/);
  const colour = sel => page.$eval(sel, e => getComputedStyle(e).color);
  assert.notEqual(await colour('#details-yaml .hl-key'), await colour('#details-yaml'), 'keys stand out');
});

test('the scripts a block runs are shown under its YAML, coloured', { skip }, async t => {
  const { page, errors } = await open(t);
  await click(page, 'job_ci__test_py');
  await page.waitForSelector('#details-scripts .script');
  assert.deepEqual(await page.$$eval('#details-scripts .script h4', hs => hs.map(h => h.textContent)), ['📜 .github/scripts/gha-gen/report-task.sh']);
  assert.ok(await page.$('#details-scripts .script pre .hl-variable'));
  await page.waitForSelector('[data-block="job_ci__test_py__s0"]');
  await settled(page);
  await page.click('#close-details');
  await page.click('#fit');
  await page.waitForFunction(() => document.querySelector('[data-block="job_ci__gate"]').getBoundingClientRect().right < innerWidth);
  await click(page, 'job_ci__gate');
  await page.waitForSelector('#details:not([hidden])');
  await page.waitForFunction(() => !document.querySelector('#details-scripts .script'));
  assert.match(await page.textContent('#details-yaml'), /node - <<'JS'/, 'inline scripts show in the YAML itself');
  assert.deepEqual(errors, []);
});
