/** The graph explorer: one self-contained page; Mermaid itself loads from a CDN. */
// ponytail: Mermaid comes from jsDelivr, so the page needs network access; vendor it if offline use matters.
export const page = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>gha-gen explorer</title>
<style>
  :root { color-scheme: light dark; font: 14px system-ui, sans-serif; }
  body { margin: 0; display: grid; grid-template-columns: minmax(320px, 26rem) 1fr; height: 100vh; }
  aside { overflow: auto; padding: 1rem; border-right: 1px solid #8884; display: flex; flex-direction: column; gap: 1rem; }
  main { display: grid; grid-template-rows: auto 1fr auto; min-width: 0; }
  #toolbar { display: flex; flex-wrap: wrap; gap: .5rem 1rem; align-items: center; padding: .5rem 1rem; border-bottom: 1px solid #8884; }
  #diagram { overflow: auto; padding: 1rem; }
  #diagram svg { max-width: none; }
  #diagram .node, #diagram .cluster { cursor: pointer; }
  #details { max-height: 35vh; overflow: auto; margin: 0; padding: .5rem 1rem; border-top: 1px solid #8884; white-space: pre; font: 12px ui-monospace, monospace; }
  #details:empty { display: none; }
  textarea { width: 100%; min-height: 14rem; box-sizing: border-box; font: 12px ui-monospace, monospace; }
  fieldset { border: 1px solid #8884; margin: 0 0 .25rem; padding: .25rem .5rem; }
  label.field { display: grid; grid-template-columns: 9rem 1fr; gap: .5rem; align-items: center; margin: .15rem 0; }
  label.field span { overflow: hidden; text-overflow: ellipsis; }
  #status { min-height: 1.2em; }
  #status.error { color: #d33; white-space: pre-wrap; }
  h2 { font-size: 1rem; margin: 0 0 .5rem; }
</style>
</head>
<body>
<aside>
  <section><h2>What if…</h2><div id="form"></div></section>
  <section><h2 id="file">Configuration</h2><textarea id="yaml" spellcheck="false" aria-label="Configuration YAML"></textarea></section>
  <section>
    <button id="save">Save configuration</button>
    <button id="generate">Save and regenerate workflows</button>
    <button id="reload">Discard changes</button>
    <p id="status" role="status"></p>
  </section>
</aside>
<main>
  <div id="toolbar">
    <span>Preset: <button data-preset="logical">Logical</button> <button data-preset="physical">Physical</button></span>
    <span id="levels"></span>
    <span>Zoom: <button id="out" aria-label="Zoom out">−</button> <button id="in" aria-label="Zoom in">+</button></span>
  </div>
  <div id="diagram"></div>
  <pre id="details" aria-live="polite"></pre>
</main>
<script type="module">
import mermaid from 'https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs';
mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'default' });
const $ = id => document.getElementById(id);
const levels = ['stages', 'workflows', 'jobs', 'steps', 'actions'];
const presets = { logical: ['stages', 'workflows'], physical: ['workflows', 'stages', 'jobs'] };
let shown = new Set(presets.physical), zoom = 1, details = {}, structure = '', drawn = 0;
for (const level of levels) {
  const box = Object.assign(document.createElement('input'), { type: 'checkbox', id: 'level-' + level });
  box.onchange = () => { box.checked ? shown.add(level) : shown.delete(level); update(); };
  const label = Object.assign(document.createElement('label'), { htmlFor: box.id, textContent: ' ' + level + ' ' });
  $('levels').append(box, label);
}
const status = (text, error = false) => { $('status').textContent = text; $('status').className = error ? 'error' : ''; };
const post = async (path, body) => { const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); return [r.ok, await r.json()]; };
async function update(set) {
  for (const level of levels) $('level-' + level).checked = shown.has(level);
  const [, r] = await post('api/render', { yaml: $('yaml').value, detail: [...shown].join(',') || 'stages', ...(set ? { set } : {}) });
  if ($('yaml').value !== r.yaml) $('yaml').value = r.yaml;
  if (r.error) return status(r.error, true);
  status('');
  const shape = JSON.stringify(r.config, (k, v) => v !== null && typeof v === 'object' ? v : typeof v);
  if (shape !== structure) { structure = shape; $('form').replaceChildren(form(r.config, [])); }
  details = r.details;
  const { svg } = await mermaid.render('graph' + drawn++, r.mermaid);
  $('diagram').innerHTML = svg;
  const element = $('diagram').querySelector('svg');
  element.dataset.width = element.viewBox.baseVal.width;
  scale();
  const keys = Object.keys(details).sort((a, b) => b.length - a.length);
  for (const node of element.querySelectorAll('.node, .cluster')) {
    const key = keys.find(k => node.id.includes(k));
    if (key) node.addEventListener('click', e => { e.stopPropagation(); $('details').textContent = details[key]; });
  }
}
function scale() { const svg = $('diagram').querySelector('svg'); if (svg) svg.style.width = svg.dataset.width * zoom + 'px'; }
/** One input per scalar of the configuration; groups for mappings and lists. */
function form(value, path) {
  if (value !== null && typeof value === 'object') {
    const set = document.createElement(path.length ? 'fieldset' : 'div');
    if (path.length) set.append(Object.assign(document.createElement('legend'), { textContent: path.at(-1) }));
    for (const [key, child] of Object.entries(value)) set.append(form(child, [...path, Array.isArray(value) ? Number(key) : key]));
    return set;
  }
  const input = document.createElement('input');
  if (typeof value === 'boolean') { input.type = 'checkbox'; input.checked = value; }
  else { input.type = typeof value === 'number' ? 'number' : 'text'; input.value = value ?? ''; }
  input.onchange = () => update({ path, value: input.type === 'checkbox' ? input.checked : input.type === 'number' ? Number(input.value) : input.value });
  const label = document.createElement('label');
  label.className = 'field';
  label.append(Object.assign(document.createElement('span'), { textContent: path.join('.'), title: path.join('.') }), input);
  return label;
}
async function save(generate) {
  const [ok, r] = await post('api/save', { yaml: $('yaml').value, generate });
  status(ok ? 'Saved ' + r.saved + (generate ? (r.changed.length ? '; ' + r.changed.join(', ') : '; workflows up to date') : '') : r.error, !ok);
}
async function load() {
  const state = await (await fetch('api/state')).json();
  $('file').textContent = state.path;
  $('yaml').value = state.yaml;
  structure = '';
  await update();
}
let timer;
$('yaml').oninput = () => { clearTimeout(timer); timer = setTimeout(() => update(), 400); };
$('save').onclick = () => save(false);
$('generate').onclick = () => save(true);
$('reload').onclick = load;
$('in').onclick = () => { zoom *= 1.25; scale(); };
$('out').onclick = () => { zoom /= 1.25; scale(); };
for (const button of document.querySelectorAll('[data-preset]')) button.onclick = () => { shown = new Set(presets[button.dataset.preset]); update(); };
load();
</script>
</body>
</html>
`;
