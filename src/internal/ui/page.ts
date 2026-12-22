/** The explorer page: markup and styles. Its script is the compiled `client.ts`; Mermaid loads from a CDN. */
// ponytail: Mermaid comes from jsDelivr, so the page needs network access; vendor it if offline use matters.
export const page = String.raw`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>gha-gen explorer</title>
<link rel="icon" href="data:,">
<style>
  :root {
    color-scheme: light dark;
    --bg: #f6f8fa; --panel: #ffffff; --text: #1f2328; --muted: #656d76; --line: #d0d7de; --accent: #0969da; --accent-text: #ffffff;
    --chip: #eaeef2; --danger: #cf222e; --ok: #1a7f37; --dot: #d0d7de; --side: 360px;
    --hl-key: #0550ae; --hl-string: #116329; --hl-literal: #953800; --hl-comment: #6e7781; --hl-expr: #8250df; --hl-keyword: #cf222e;
    font: 14px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
  }
  @media (prefers-color-scheme: dark) {
    :root { --bg: #0d1117; --panel: #161b22; --text: #e6edf3; --muted: #8d96a0; --line: #30363d; --accent: #2f81f7; --chip: #21262d; --danger: #f85149; --ok: #3fb950; --dot: #30363d;
      --hl-key: #79c0ff; --hl-string: #7ee787; --hl-literal: #ffa657; --hl-comment: #8b949e; --hl-expr: #d2a8ff; --hl-keyword: #ff7b72; }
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
  /* The editor: a textarea with transparent text over the same text, coloured; both scroll together. */
  #editor { position: relative; background: var(--bg); border-radius: 6px; }
  #editor textarea, #yaml-colours { margin: 0; font: 12px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace; padding: .5rem; border: 1px solid var(--line); border-radius: 6px; white-space: pre; tab-size: 2; }
  #editor textarea { position: relative; display: block; width: 100%; min-height: 16rem; resize: vertical; background: transparent; color: transparent; caret-color: var(--text); }
  #yaml-colours { position: absolute; inset: 0; overflow: hidden; pointer-events: none; color: var(--text); border-color: transparent; }
  .hl-key { color: var(--hl-key); } .hl-string, .hl-block { color: var(--hl-string); } .hl-literal, .hl-variable { color: var(--hl-literal); }
  .hl-comment { color: var(--hl-comment); font-style: italic; } .hl-expr { color: var(--hl-expr); } .hl-keyword { color: var(--hl-keyword); }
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
  #details-body { overflow: auto; min-height: 0; }
  #details pre { margin: 0; padding: .6rem .75rem; font: 12px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace; }
  #details .script h4 { margin: 0; padding: .4rem .75rem; font-size: .8rem; font-weight: 600; border-top: 1px solid var(--line); background: var(--chip); position: sticky; top: 0; }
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
      <p class="note">How each strategy would run CI: jobs, runners (each matrix cell takes one), waves (jobs that wait for one another), and the runners of the widest wave. Click a row to try it.</p></section>
    <section><h2>🧪 What if… <label class="check" title="Keys absent from the configuration, shown with their defaults"><input type="checkbox" id="show-defaults" checked> unset keys</label></h2><div id="form"></div></section>
    <section><h2 id="file">📝 Configuration</h2><div id="editor"><pre id="yaml-colours" aria-hidden="true"></pre><textarea id="yaml" spellcheck="false" wrap="off" aria-label="Configuration YAML"></textarea></div></section>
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
      <div id="details-body"><pre id="details-yaml"></pre><div id="details-scripts"></div></div>
    </section>
  </main>
</div>
<script type="module" src="ui/client.js"></script>
</body>
</html>
`;
