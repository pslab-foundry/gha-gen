/** The graph explorer: one self-contained page; Mermaid itself loads from a CDN. */
// ponytail: Mermaid comes from jsDelivr, so the page needs network access; vendor it if offline use matters.
export const page = String.raw`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>gha-gen explorer</title>
<style>
  :root {
    color-scheme: light dark;
    --bg: #f6f8fa; --panel: #ffffff; --text: #1f2328; --muted: #656d76; --line: #d0d7de; --accent: #0969da; --accent-text: #ffffff;
    --chip: #eaeef2; --danger: #cf222e; --ok: #1a7f37; --dot: #d0d7de; --side: 360px;
    font: 14px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
  }
  @media (prefers-color-scheme: dark) {
    :root { --bg: #0d1117; --panel: #161b22; --text: #e6edf3; --muted: #8d96a0; --line: #30363d; --accent: #2f81f7; --chip: #21262d; --danger: #f85149; --ok: #3fb950; --dot: #30363d; }
  }
  * { box-sizing: border-box; }
  [hidden] { display: none !important; }
  body { margin: 0; height: 100vh; display: grid; grid-template-rows: auto 1fr; background: var(--bg); color: var(--text); overflow: hidden; }
  button { font: inherit; color: inherit; background: var(--panel); border: 1px solid var(--line); border-radius: 6px; padding: .3rem .7rem; cursor: pointer; }
  button:hover { border-color: var(--muted); }
  button:focus-visible, input:focus-visible, textarea:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
  button.primary { background: var(--accent); border-color: var(--accent); color: var(--accent-text); }
  button.icon { width: 2rem; height: 2rem; padding: 0; display: inline-grid; place-items: center; }
  header { display: flex; align-items: center; gap: .75rem; flex-wrap: wrap; padding: .5rem .75rem; background: var(--panel); border-bottom: 1px solid var(--line); }
  header h1 { font-size: 1rem; margin: 0 .5rem 0 0; display: flex; align-items: center; gap: .4rem; }
  .group { display: inline-flex; border: 1px solid var(--line); border-radius: 6px; overflow: hidden; }
  .group button { border: 0; border-radius: 0; border-right: 1px solid var(--line); }
  .group button:last-child { border-right: 0; }
  .group button[aria-pressed="true"] { background: var(--accent); color: var(--accent-text); }
  .chips { display: inline-flex; gap: .35rem; flex-wrap: wrap; }
  .chips button { border-radius: 999px; padding: .15rem .65rem; background: var(--chip); border-color: transparent; color: var(--muted); }
  .chips button[aria-pressed="true"] { background: color-mix(in srgb, var(--accent) 15%, transparent); border-color: var(--accent); color: var(--text); }
  #status { margin-left: auto; display: flex; align-items: center; gap: .4rem; color: var(--muted); font-size: .85rem; max-width: 40vw; }
  #status.error { color: var(--danger); }
  #status.busy::before { content: ""; width: .8rem; height: .8rem; border: 2px solid var(--line); border-top-color: var(--accent); border-radius: 50%; animation: spin .7s linear infinite; }
  @keyframes spin { to { transform: rotate(1turn); } }
  #app { display: grid; grid-template-columns: var(--side) 5px 1fr; min-height: 0; position: relative; }
  body.hidden-side #app { grid-template-columns: 0 0 1fr; }
  body.hidden-side aside, body.hidden-side #splitter { visibility: hidden; }
  aside { background: var(--panel); overflow: auto; display: flex; flex-direction: column; min-width: 0; }
  aside section { padding: .75rem 1rem; border-bottom: 1px solid var(--line); }
  aside h2 { font-size: .8rem; text-transform: uppercase; letter-spacing: .04em; color: var(--muted); margin: 0 0 .5rem; }
  #splitter { cursor: col-resize; background: var(--line); touch-action: none; }
  #splitter:hover, #splitter.dragging { background: var(--accent); }
  #actions { position: sticky; bottom: 0; background: var(--panel); display: flex; flex-wrap: wrap; gap: .5rem; margin-top: auto; border-top: 1px solid var(--line); border-bottom: 0; }
  #message { flex-basis: 100%; margin: 0; font-size: .85rem; color: var(--muted); white-space: pre-wrap; }
  #message.error { color: var(--danger); }
  #message.ok { color: var(--ok); }
  textarea { width: 100%; min-height: 16rem; resize: vertical; font: 12px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace; background: var(--bg); color: var(--text); border: 1px solid var(--line); border-radius: 6px; padding: .5rem; }
  details.field-group { border-left: 2px solid var(--line); margin: .25rem 0 .25rem .25rem; padding-left: .6rem; }
  details.field-group > summary { cursor: pointer; color: var(--muted); font-weight: 600; padding: .15rem 0; }
  label.field, div.field { display: grid; grid-template-columns: minmax(6rem, 40%) 1fr 1.4rem; gap: .4rem; align-items: center; margin: .2rem 0; }
  .field .unset { color: var(--muted); font-style: italic; font-size: .85rem; }
  .field button.reset { width: 1.4rem; height: 1.4rem; padding: 0; border: 0; color: var(--muted); background: transparent; }
  .field button.reset:hover { color: var(--danger); }
  .default > span, .default > summary { font-style: italic; opacity: .75; }
  #form.hide-defaults .default { display: none; }
  label.check { display: flex; align-items: center; gap: .4rem; color: var(--muted); font-size: .85rem; flex-basis: 100%; }
  label.check input { accent-color: var(--accent); }
  aside h2 { display: flex; align-items: center; gap: .5rem; }
  aside h2 label.check { flex-basis: auto; margin-left: auto; text-transform: none; letter-spacing: 0; font-weight: normal; }
  table#compare { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; font-size: .85rem; }
  #compare th, #compare td { padding: .25rem .4rem; text-align: right; border-bottom: 1px solid var(--line); }
  #compare th:first-child, #compare td:first-child { text-align: left; }
  #compare th { color: var(--muted); font-weight: 600; cursor: help; }
  #compare tbody tr { cursor: pointer; }
  #compare tbody tr:hover { background: var(--chip); }
  #compare tr.current { font-weight: 700; box-shadow: inset 3px 0 var(--accent); }
  #compare td.best { color: var(--ok); }
  #compare td.error { color: var(--danger); text-align: left; font-weight: normal; white-space: normal; }
  .note { color: var(--muted); font-size: .8rem; margin: .4rem 0 0; }
  #stale { position: absolute; top: .75rem; left: 50%; transform: translateX(-50%); display: flex; gap: .5rem; align-items: center; background: var(--panel); border: 1px solid var(--accent); border-radius: 999px; padding: .2rem .3rem .2rem .8rem; box-shadow: 0 1px 3px #0002; font-size: .85rem; }
  label.field span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--muted); }
  .field select, label.field input:not([type=checkbox]) { width: 100%; font: inherit; color: inherit; background: var(--bg); border: 1px solid var(--line); border-radius: 6px; padding: .2rem .45rem; }
  label.field input[type=checkbox] { justify-self: start; width: 1rem; height: 1rem; accent-color: var(--accent); }
  #canvas { position: relative; overflow: hidden; cursor: grab; touch-action: none; user-select: none;
    background-color: var(--bg); background-image: radial-gradient(var(--dot) 1px, transparent 1px); background-size: 18px 18px; }
  #canvas.panning { cursor: grabbing; }
  #viewport { position: absolute; left: 0; top: 0; transform-origin: 0 0; will-change: transform; }
  #viewport svg { display: block; max-width: none; overflow: visible; }
  #viewport .node.expandable, #viewport .cluster.expandable { cursor: pointer; }
  #viewport .node.expandable:hover > *, #viewport .cluster.expandable:hover > rect { filter: drop-shadow(0 0 4px color-mix(in srgb, var(--accent) 55%, transparent)); }
  #viewport .selected > rect, #viewport .selected > path, #viewport .selected > polygon { stroke: var(--accent) !important; stroke-width: 2.5px !important; }
  #empty { position: absolute; inset: 0; display: grid; place-items: center; color: var(--muted); pointer-events: none; }
  #zoom { position: absolute; right: .75rem; bottom: .75rem; display: flex; align-items: center; gap: .25rem; background: var(--panel); border: 1px solid var(--line); border-radius: 8px; padding: .25rem; box-shadow: 0 1px 3px #0002; }
  #zoom output { min-width: 3.2rem; text-align: center; font-variant-numeric: tabular-nums; color: var(--muted); font-size: .85rem; }
  #zoom button { border: 0; }
  #hint { position: absolute; left: .75rem; bottom: .75rem; color: var(--muted); font-size: .8rem; background: color-mix(in srgb, var(--panel) 85%, transparent); padding: .2rem .5rem; border-radius: 6px; }
  #details { position: absolute; top: .75rem; right: .75rem; width: min(30rem, calc(100% - 1.5rem)); max-height: calc(100% - 5rem); display: flex; flex-direction: column; background: var(--panel); border: 1px solid var(--line); border-radius: 8px; box-shadow: 0 8px 24px #0003; }
  #details[hidden] { display: none; }
  #details header { padding: .4rem .5rem .4rem .75rem; border-bottom: 1px solid var(--line); }
  #details h3 { margin: 0; font-size: .9rem; flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  #details pre { margin: 0; padding: .6rem .75rem; overflow: auto; font: 12px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace; }
  @media (max-width: 800px) {
    #app { grid-template-columns: 0 0 1fr; }
    aside { position: absolute; inset: 0 auto 0 0; width: min(90vw, var(--side)); z-index: 2; box-shadow: 0 8px 24px #0004; }
    #splitter { display: none; }
    #hint { display: none; }
  }
</style>
</head>
<body>
<header>
  <button class="icon" id="toggle-side" aria-label="Show or hide the configuration panel" aria-expanded="true" title="Configuration panel (\)">☰</button>
  <h1>🧭 gha-gen</h1>
  <div class="group" role="group" aria-label="Preset">
    <button data-preset="logical" title="Stages and the workflow files they map to">Logical</button>
    <button data-preset="physical" title="Jobs of the compiled workflows, by stage">Physical</button>
  </div>
  <div class="chips" id="levels" role="group" aria-label="Levels of detail"></div>
  <div id="status" role="status" aria-live="polite"></div>
</header>
<div id="app">
  <aside id="side">
    <section><h2>⚖️ Execution strategies</h2><table id="compare"></table>
      <p class="note">How each strategy would run CI: jobs, runners (each matrix cell takes one), waves (jobs that wait for one another), and peak runners at once. Click a row to try it.</p></section>
    <section><h2>🧪 What if… <label class="check" title="Keys absent from the configuration, shown with their defaults"><input type="checkbox" id="show-defaults" checked> unset keys</label></h2><div id="form"></div></section>
    <section><h2 id="file">📝 Configuration</h2><textarea id="yaml" spellcheck="false" aria-label="Configuration YAML"></textarea></section>
    <section id="actions">
      <button id="redraw" title="Redraw the graph from the edited configuration (R)">🖼️ Redraw</button>
      <button id="regenerate" title="Write the workflows on disk from the edited configuration">⚙️ Regenerate workflows</button>
      <button class="primary" id="both" title="Redraw the graph and write the workflows">🖼️ + ⚙️ Both</button>
      <label class="check"><input type="checkbox" id="live"> Redraw as I edit</label>
      <label class="check"><input type="checkbox" id="with-config" checked> Regenerating also saves <span id="config-name">the configuration</span></label>
      <button id="save" title="Write the configuration only">💾 Save config only</button>
      <button id="reload" title="Reload the configuration from disk">↺ Discard edits</button>
      <p id="message" role="status"></p>
    </section>
  </aside>
  <div id="splitter" role="separator" aria-orientation="vertical" aria-label="Resize the configuration panel" tabindex="0"></div>
  <main id="canvas" tabindex="0" aria-label="Workflow graph: drag or scroll to move, pinch or Ctrl+scroll to zoom">
    <div id="viewport"></div>
    <div id="empty">Loading…</div>
    <div id="stale" hidden>Edited since drawn <button class="primary" id="stale-redraw">🖼️ Redraw</button></div>
    <div id="hint">Click a block to open or close it · drag to move · pinch or Ctrl+scroll to zoom · double-click to fit</div>
    <div id="zoom">
      <button class="icon" id="out" aria-label="Zoom out" title="Zoom out (−)">−</button>
      <output id="scale">100%</output>
      <button class="icon" id="in" aria-label="Zoom in" title="Zoom in (+)">+</button>
      <button class="icon" id="fit" aria-label="Fit to screen" title="Fit (0)">⤢</button>
    </div>
    <section id="details" hidden aria-label="Block details">
      <header><h3 id="details-title"></h3><button class="icon" id="close-details" aria-label="Close details">✕</button></header>
      <pre id="details-yaml"></pre>
    </section>
  </main>
</div>
<script type="module">
const $ = id => document.getElementById(id);
const levels = ['stages', 'workflows', 'jobs', 'steps', 'actions'];
const icons = { stages: '🏗️', workflows: '📄', jobs: '⚙️', steps: '▶️', actions: '🧩' };
const presets = { logical: ['stages', 'workflows'], physical: ['workflows', 'stages', 'jobs'] };
const state = { shown: new Set(presets.physical), expand: new Set(), selected: null, details: {}, expandable: new Set(), config: '', text: '', schema: {} };
const view = { x: 0, y: 0, k: 1, fitted: false };

// ---- Status --------------------------------------------------------------------------------------------------
const status = (text, kind = '') => { $('status').textContent = text; $('status').className = kind; };
const message = (text, kind = '') => { $('message').textContent = text; $('message').className = kind; };

// ---- Side panel: hide and resize -----------------------------------------------------------------------------
const narrow = matchMedia('(max-width: 800px)');
function setSide(visible) {
  document.body.classList.toggle('hidden-side', !visible);
  $('toggle-side').setAttribute('aria-expanded', String(visible));
  localStorage.setItem('gha-gen.side', visible ? 'shown' : 'hidden');
}
setSide(!narrow.matches && localStorage.getItem('gha-gen.side') !== 'hidden');
const width = Number(localStorage.getItem('gha-gen.width'));
if (width) document.documentElement.style.setProperty('--side', width + 'px');
$('toggle-side').onclick = () => setSide(document.body.classList.contains('hidden-side'));
$('splitter').addEventListener('pointerdown', e => {
  const splitter = $('splitter');
  splitter.setPointerCapture(e.pointerId);
  splitter.classList.add('dragging');
  const move = m => {
    const w = Math.min(Math.max(m.clientX, 240), innerWidth * 0.7);
    document.documentElement.style.setProperty('--side', w + 'px');
    localStorage.setItem('gha-gen.width', String(Math.round(w)));
  };
  splitter.addEventListener('pointermove', move);
  splitter.addEventListener('pointerup', () => { splitter.removeEventListener('pointermove', move); splitter.classList.remove('dragging'); }, { once: true });
});
$('splitter').addEventListener('keydown', e => {
  const current = $('side').getBoundingClientRect().width, step = e.key === 'ArrowLeft' ? -24 : e.key === 'ArrowRight' ? 24 : 0;
  if (step) document.documentElement.style.setProperty('--side', Math.max(240, current + step) + 'px');
});

// ---- Pan and zoom: drag, wheel/trackpad, pinch, keyboard ------------------------------------------------------
const canvas = $('canvas'), viewport = $('viewport');
let frame = 0;
function apply() {
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(() => {
    viewport.style.transform = 'translate(' + view.x + 'px,' + view.y + 'px) scale(' + view.k + ')';
    $('scale').value = Math.round(view.k * 100) + '%';
  });
}
function zoomAt(px, py, factor) {
  const k = Math.min(Math.max(view.k * factor, 0.08), 4);
  view.x = px - (px - view.x) * (k / view.k);
  view.y = py - (py - view.y) * (k / view.k);
  view.k = k;
  apply();
}
function fit() {
  const svg = viewport.querySelector('svg');
  if (!svg) return;
  const w = svg.width.baseVal.value, h = svg.height.baseVal.value, box = canvas.getBoundingClientRect();
  view.k = Math.min((box.width - 48) / w, (box.height - 80) / h, 1.25);
  view.x = (box.width - w * view.k) / 2;
  view.y = Math.max(24, (box.height - h * view.k) / 2);
  apply();
}
const centre = () => { const b = canvas.getBoundingClientRect(); return [b.width / 2, b.height / 2]; };
canvas.addEventListener('wheel', e => {
  e.preventDefault();
  const b = canvas.getBoundingClientRect();
  // Trackpad pinches arrive as wheel events with ctrlKey; plain scrolling pans, like GitHub's run graph.
  if (e.ctrlKey || e.metaKey) zoomAt(e.clientX - b.left, e.clientY - b.top, Math.exp(-Math.max(-40, Math.min(40, e.deltaY * (e.deltaMode ? 20 : 1))) * 0.01));
  else { view.x -= e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX; view.y -= e.shiftKey && !e.deltaX ? 0 : e.deltaY; apply(); }
}, { passive: false });
const pointers = new Map();
let moved = 0, pinch = null, pressed = null;
canvas.addEventListener('pointerdown', e => {
  if (e.target.closest('#zoom, #details') || e.button !== 0) return;
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, [e.clientX, e.clientY]);
  if (pointers.size === 1) { moved = 0; pressed = e.target.closest('[data-block]')?.dataset.block ?? null; }
  canvas.classList.add('panning');
});
canvas.addEventListener('pointermove', e => {
  const last = pointers.get(e.pointerId);
  if (!last) return;
  const now = [e.clientX, e.clientY];
  pointers.set(e.pointerId, now);
  if (pointers.size === 1) {
    view.x += now[0] - last[0]; view.y += now[1] - last[1];
    moved += Math.abs(now[0] - last[0]) + Math.abs(now[1] - last[1]);
    apply();
  } else if (pointers.size === 2) {
    const [a, b] = [...pointers.values()], box = canvas.getBoundingClientRect();
    const distance = Math.hypot(a[0] - b[0], a[1] - b[1]), mid = [(a[0] + b[0]) / 2 - box.left, (a[1] + b[1]) / 2 - box.top];
    if (pinch) { view.x += mid[0] - pinch.mid[0]; view.y += mid[1] - pinch.mid[1]; zoomAt(mid[0], mid[1], distance / pinch.distance); }
    pinch = { distance, mid };
    moved = Infinity;
  }
});
// Captured pointers send clicks to the canvas, so a press that did not move activates the block it started on.
const release = e => {
  const tap = e.type === 'pointerup' && pointers.size === 1 && moved < 5 && pressed;
  pointers.delete(e.pointerId);
  if (pointers.size < 2) pinch = null;
  if (!pointers.size) canvas.classList.remove('panning');
  if (tap) select(pressed, true);
};
canvas.addEventListener('pointerup', release);
canvas.addEventListener('pointercancel', release);
canvas.addEventListener('dblclick', e => { if (!e.target.closest('.node, .cluster, #zoom, #details')) fit(); });
canvas.addEventListener('keydown', e => {
  const [cx, cy] = centre(), pan = 60;
  const keys = { '+': () => zoomAt(cx, cy, 1.25), '=': () => zoomAt(cx, cy, 1.25), '-': () => zoomAt(cx, cy, 0.8), '0': fit,
    ArrowLeft: () => { view.x += pan; apply(); }, ArrowRight: () => { view.x -= pan; apply(); }, ArrowUp: () => { view.y += pan; apply(); }, ArrowDown: () => { view.y -= pan; apply(); } };
  if (keys[e.key]) { e.preventDefault(); keys[e.key](); }
});
document.addEventListener('keydown', e => { if (e.key === '\\' && !e.target.closest('input, textarea')) setSide(document.body.classList.contains('hidden-side')); if (e.key === 'Escape') $('details').hidden = true; });
$('in').onclick = () => zoomAt(...centre(), 1.25);
$('out').onclick = () => zoomAt(...centre(), 0.8);
$('fit').onclick = fit;
$('close-details').onclick = () => { $('details').hidden = true; state.selected = null; mark(); };

// ---- Rendering: latest request wins, unchanged diagrams are not redrawn ----------------------------------------
let mermaid = null, sequence = 0, drawn = 0, inflight = null;
// ELK lays out nested blocks far more compactly than Mermaid's default; without it the page falls back to that default.
const mermaidReady = Promise.all([import('https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs'), import('https://cdn.jsdelivr.net/npm/@mermaid-js/layout-elk@0/dist/mermaid-layout-elk.esm.min.mjs').catch(() => null)]).then(([m, elk]) => {
  mermaid = m.default;
  if (elk) mermaid.registerLayoutLoaders(elk.default);
  const dark = matchMedia('(prefers-color-scheme: dark)').matches;
  mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: 'base', ...(elk ? { layout: 'elk', elk: { mergeEdges: true, nodePlacementStrategy: 'BRANDES_KOEPF' } } : {}),
    themeVariables: { fontFamily: getComputedStyle(document.body).fontFamily, fontSize: '14px', lineColor: dark ? '#6e7681' : '#8c959f', primaryTextColor: dark ? '#e6edf3' : '#1f2328', clusterBkg: 'transparent', clusterBorder: dark ? '#30363d' : '#d0d7de', edgeLabelBackground: 'transparent' },
    flowchart: { curve: 'basis', nodeSpacing: 28, rankSpacing: 56, padding: 14, htmlLabels: true, diagramPadding: 8 } });
}, () => { status('Could not load Mermaid from jsDelivr: the graph needs network access', 'error'); });
const post = async (path, body, signal) => { const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal }); return [r.ok, await r.json()]; };
function syncControls() {
  for (const button of document.querySelectorAll('[data-preset]')) {
    const levels = presets[button.dataset.preset];
    button.setAttribute('aria-pressed', String(levels.length === state.shown.size && levels.every(l => state.shown.has(l))));
  }
  for (const level of levels) $('level-' + level).setAttribute('aria-pressed', String(state.shown.has(level)));
}
async function update(options = {}) {
  syncControls();
  const id = ++sequence;
  inflight?.abort();
  inflight = new AbortController();
  status('Updating…', 'busy');
  let r;
  try {
    [, r] = await post('api/render', { yaml: $('yaml').value, detail: [...state.shown].join(',') || 'workflows', expand: [...state.expand], ...(options.set ? { set: options.set } : {}) }, inflight.signal);
  } catch (e) {
    if (e.name !== 'AbortError') status('The explorer server is not reachable', 'error');
    return;
  }
  if (id !== sequence) return;
  if ($('yaml').value !== r.yaml && document.activeElement !== $('yaml')) $('yaml').value = r.yaml;
  if (r.error) return status('⚠️ ' + r.error, 'error');
  const config = JSON.stringify(r.config);
  if (config !== state.config) { state.config = config; rebuildForm(r.config); }
  comparison(r);
  const summary = r.stats.jobs + ' jobs · ' + r.stats.runners + ' runners · ' + r.stats.waves + ' waves · up to ' + r.stats.peak + ' at once';
  const draw = options.draw || $('live').checked || !state.text;
  $('stale').hidden = draw || r.mermaid === state.text;
  if (!draw) return status(summary + ' · not redrawn');
  state.details = r.details;
  state.expandable = new Set(r.expandable);
  await mermaidReady;
  if (!mermaid || id !== sequence) return;
  if (r.mermaid !== state.text) {
    // Keep the clicked block where it was on screen.
    const anchor = options.anchor && blockElement(options.anchor)?.getBoundingClientRect();
    const { svg } = await mermaid.render('graph' + drawn++, r.mermaid);
    if (id !== sequence) return;
    state.text = r.mermaid;
    viewport.innerHTML = svg;
    const element = viewport.querySelector('svg');
    const box = element.viewBox.baseVal;
    element.setAttribute('width', box.width);
    element.setAttribute('height', box.height);
    element.removeAttribute('style');
    $('empty').hidden = true;
    wire(element);
    const after = options.anchor && blockElement(options.anchor)?.getBoundingClientRect();
    if (!view.fitted || options.refit) { fit(); view.fitted = true; }
    else if (anchor && after) { view.x += anchor.left - after.left; view.y += anchor.top - after.top; apply(); }
  }
  mark();
  status(summary);
}
/** The block id an SVG element stands for: clusters carry it, nodes embed it in flowchart-<id>-<n>. */
function blockOf(element) {
  const match = element.id.match(/flowchart-(.+)-\d+$/);
  const id = match ? match[1] : element.id;
  if (state.details[id]) return id;
  return Object.keys(state.details).sort((a, b) => b.length - a.length).find(k => element.id.includes(k));
}
const blockElement = id => [...viewport.querySelectorAll('.node, .cluster')].find(e => blockOf(e) === id);
function wire(svg) {
  for (const element of svg.querySelectorAll('.node, .cluster')) {
    const id = blockOf(element);
    if (!id) continue;
    element.dataset.block = id;
    if (state.expandable.has(id)) element.classList.add('expandable');
    element.setAttribute('tabindex', '0');
    element.setAttribute('role', 'button');
    element.setAttribute('aria-label', title(id) + (state.expandable.has(id) ? ' (press Enter to open or close)' : ''));
    element.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); select(id, true); } });
  }
}
/** A block's label, without its "▸ n jobs" hint. */
const title = id => { const e = blockElement(id)?.querySelector('.nodeLabel'); return e ? e.innerText.split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('▸')).join(' · ') : id; };
function mark() {
  for (const element of viewport.querySelectorAll('.selected')) element.classList.remove('selected');
  if (state.selected) blockElement(state.selected)?.classList.add('selected');
}
/** Show a block's YAML and open or close it by one level, leaving every other block as it is. */
function select(id, toggle) {
  state.selected = id;
  $('details-title').textContent = title(id);
  $('details-yaml').textContent = state.details[id] || '';
  $('details').hidden = false;
  mark();
  if (toggle && state.expandable.has(id)) {
    state.expand.has(id) ? state.expand.delete(id) : state.expand.add(id);
    update({ anchor: id, draw: true });
  }
}

// ---- Toolbar ---------------------------------------------------------------------------------------------------
for (const level of levels) {
  const button = Object.assign(document.createElement('button'), { id: 'level-' + level, textContent: icons[level] + ' ' + level, title: 'Show ' + level });
  button.onclick = () => { state.shown.has(level) ? state.shown.delete(level) : state.shown.add(level); state.expand.clear(); update({ refit: true, draw: true }); };
  $('levels').append(button);
}
for (const button of document.querySelectorAll('[data-preset]'))
  button.onclick = () => { state.shown = new Set(presets[button.dataset.preset]); state.expand.clear(); update({ refit: true, draw: true }); };

// ---- What-if form: every key of the schema, set or not; unset ones show their defaults ---------------------------
const resolve = schema => { while (schema && schema.$ref) schema = state.schema.$defs[schema.$ref.split('/').pop()]; return schema || {}; };
/** For a choice of shapes, the one a value fits; without a value, none can be told apart. */
function shapeOf(schema, value) {
  schema = resolve(schema);
  if (!schema.oneOf || schema.properties) return schema;
  const fits = o => o.type === 'object' ? value !== null && typeof value === 'object' && !Array.isArray(value) && Object.entries(o.properties || {}).every(([k, p]) => p.const === undefined || value[k] === p.const)
    : o.type === 'array' ? Array.isArray(value) : o.type ? typeof value === o.type : false;
  return value === undefined ? {} : schema.oneOf.map(resolve).find(fits) || {};
}
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const scalarList = schema => schema.type === 'array' && !['object', 'array'].includes(resolve(schema.items).type);
const opened = new Map();
const element = (tag, props, ...children) => { const e = Object.assign(document.createElement(tag), props); e.append(...children); return e; };
function rebuildForm(config) {
  const focused = document.activeElement?.closest('#form') && document.activeElement.dataset.path;
  state.schema.properties ? $('form').replaceChildren(...entries(state.schema, config, [])) : $('form').replaceChildren(element('p', { className: 'note', textContent: 'No schema' }));
  if (focused) $('form').querySelector('[data-path="' + CSS.escape(focused) + '"]')?.focus();
}
/** The fields of an object or array: schema keys first, then the others it holds. */
function entries(schema, value, path) {
  if (Array.isArray(value)) return value.map((v, i) => node(String(i), resolve(schema.items), v, true, [...path, i], true));
  const own = schema.properties || {}, extra = isObject(schema.additionalProperties) ? schema.additionalProperties : {};
  const keys = [...new Set([...Object.keys(own), ...Object.keys(isObject(value) ? value : {})])];
  return keys.map(k => node(k, own[k] || extra, value?.[k], isObject(value) && k in value, [...path, k], (schema.required || []).includes(k)));
}
function node(key, declared, value, present, path, required) {
  // A reference may carry its own default and description.
  const fallback = declared.default ?? resolve(declared).default, shown = present ? value : fallback;
  const schema = shapeOf(declared, shown), description = declared.description || schema.description;
  const type = schema.enum ? 'enum' : typeof shown === 'boolean' || schema.type === 'boolean' ? 'boolean' : typeof shown === 'number' || ['integer', 'number'].includes(schema.type) ? 'number'
    : scalarList(schema) || (Array.isArray(shown) && shown.every(v => !isObject(v) && !Array.isArray(v))) ? 'list'
      : isObject(shown) || Array.isArray(shown) || schema.properties ? 'group' : schema.type === 'string' || typeof shown === 'string' ? 'text' : 'unset';
  const hint = path.join('.') + (description ? ' — ' + description : '') + (present ? '' : ' · not set' + (shown === undefined ? '' : ', default ' + JSON.stringify(shown)));
  const reset = present && !required ? [element('button', { className: 'reset', type: 'button', textContent: '×', title: 'Unset ' + path.join('.') + ': fall back to the default', onclick: e => { e.preventDefault(); update({ set: { path, delete: true } }); } })] : [];
  if (type === 'group') {
    const id = path.join('.');
    const group = element('details', { className: 'field-group' + (present ? '' : ' default'), open: opened.has(id) ? opened.get(id) : present && path.length < 2 },
      element('summary', { textContent: key + (Array.isArray(shown) ? ' [' + shown.length + ']' : ''), title: hint }), ...entries(schema, shown, path));
    group.ontoggle = () => opened.set(id, group.open);
    return group;
  }
  const name = element('span', { textContent: key, title: hint });
  if (type === 'unset') return element('div', { className: 'field default' }, name, element('span', { className: 'unset', textContent: 'not set · edit the YAML', title: hint }), ...reset);
  let input;
  if (type === 'enum') {
    input = element('select', {}, ...(shown === undefined ? [element('option', { value: '', textContent: '— not set —' })] : []),
      ...schema.enum.map(v => element('option', { value: v, textContent: v + (v === fallback ? ' (default)' : ''), selected: v === shown })));
  } else if (type === 'boolean') input = element('input', { type: 'checkbox', checked: Boolean(shown) });
  else input = element('input', { type: type === 'number' ? 'number' : 'text', value: present ? (type === 'list' ? value.join(', ') : value) : '', placeholder: shown === undefined ? 'not set' : type === 'list' ? shown.join(', ') : String(shown) });
  input.dataset.path = path.join('.');
  input.onchange = () => {
    const raw = input.type === 'checkbox' ? input.checked : input.value.trim();
    const parsed = type === 'list' ? String(raw).split(',').map(v => v.trim()).filter(Boolean) : type === 'number' && raw !== '' ? Number(raw) : raw;
    update({ set: parsed === '' || (type === 'list' && !parsed.length) ? { path, delete: true } : { path, value: parsed } });
  };
  return element('label', { className: 'field' + (present ? '' : ' default'), title: hint }, name, input, ...reset);
}
$('show-defaults').onchange = () => $('form').classList.toggle('hide-defaults', !$('show-defaults').checked);

// ---- Strategies: how parallel CI would be under each -------------------------------------------------------------
function comparison(r) {
  const rows = Object.entries(r.compare), columns = [['jobs', 'Jobs in the CI workflows'], ['runners', 'Runners, one per job or matrix cell'], ['waves', 'Waves: the longest chain of jobs waiting for one another'], ['peak', 'Most runners at once']];
  const best = Object.fromEntries(columns.map(([c]) => [c, Math.min(...rows.filter(([, s]) => !s.error).map(([, s]) => s[c]))]));
  $('compare').replaceChildren(
    element('thead', {}, element('tr', {}, element('th', { textContent: 'strategy' }), ...columns.map(([c, t]) => element('th', { textContent: c, title: t })))),
    element('tbody', {}, ...rows.map(([name, s]) => {
      const row = element('tr', { className: name === r.strategy ? 'current' : '', title: 'Try execution.strategy: ' + name },
        element('td', { textContent: name }), ...(s.error ? [element('td', { className: 'error', colSpan: 4, textContent: s.error })]
          : columns.map(([c]) => element('td', { textContent: s[c], className: c !== 'peak' && s[c] === best[c] ? 'best' : '' }))));
      row.onclick = () => update({ set: { path: ['execution', 'strategy'], value: name }, draw: true, refit: true });
      return row;
    })));
}

// ---- Configuration text, saving --------------------------------------------------------------------------------
let timer;
$('yaml').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(update, 250); });
async function save(generate, config) {
  message(generate ? 'Regenerating the workflows…' : 'Saving…');
  const [ok, r] = await post('api/save', { yaml: $('yaml').value, generate, config });
  if (!ok) return message('⚠️ ' + r.error, 'error');
  message('✓ ' + (r.saved ? 'Saved ' + r.saved : 'Configuration not saved') + (generate ? (r.changed.length ? '\n' + r.changed.join('\n') : '\nworkflows already up to date') : ''), 'ok');
}
const redraw = () => update({ draw: true });
$('redraw').onclick = $('stale-redraw').onclick = redraw;
$('regenerate').onclick = () => save(true, $('with-config').checked);
$('both').onclick = () => { redraw(); save(true, $('with-config').checked); };
$('save').onclick = () => save(false, true);
$('live').checked = localStorage.getItem('gha-gen.live') !== 'off';
$('live').onchange = () => { localStorage.setItem('gha-gen.live', $('live').checked ? 'on' : 'off'); if ($('live').checked) redraw(); };
document.addEventListener('keydown', e => { if ((e.key === 'r' || e.key === 'R') && !e.metaKey && !e.ctrlKey && !e.target.closest('input, textarea, select')) redraw(); });
async function load() {
  const current = await (await fetch('api/state')).json();
  $('file').textContent = '📝 ' + current.path;
  $('config-name').textContent = current.path;
  state.schema = current.schema || {};
  $('yaml').value = current.yaml;
  state.config = '';
  message('');
  await update({ draw: true });
}
$('reload').onclick = load;
addEventListener('resize', () => { if (!pointers.size) apply(); });
load();
</script>
</body>
</html>
`;
