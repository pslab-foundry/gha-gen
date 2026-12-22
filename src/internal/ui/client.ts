/** The explorer page's script: draws the graph with Mermaid, moves and zooms it, and edits the configuration. */
import { levels, presets } from '../graph/levels.js';
import type { Level } from '../graph/levels.js';
import { best, blockOf, field, fit as fitView, highlight, highlightBash, isObject, label, parse, scriptsIn, summary, wheelZoom, zoomAt } from './logic.js';
import type { FieldType, Schema, Stats, View } from './logic.js';

type Key = string | number;
interface Edit { readonly path: readonly Key[]; readonly value?: unknown; readonly delete?: true }
interface Rendered {
    /** Missing from some errors. */
    readonly yaml?: string;
    readonly error?: string;
    readonly config: unknown;
    readonly mermaid: string;
    readonly details: Readonly<Record<string, string>>;
    readonly expandable: readonly string[];
    /** Scripts that steps run, by path. */
    readonly scripts: Readonly<Record<string, string>>;
    readonly stats: Stats;
    readonly compare: Readonly<Record<string, Stats | { readonly error: string }>>;
    readonly strategy: string;
}
interface Mermaid {
    initialize(config: Readonly<Record<string, unknown>>): void;
    registerLayoutLoaders(loaders: unknown): void;
    render(id: string, text: string): Promise<{ svg: string }>;
}
interface UpdateOptions { readonly set?: Edit; readonly draw?: boolean; readonly refit?: boolean; readonly anchor?: string }

/** The element with `id`, which must exist and be a `type`. */
function $<T extends HTMLElement = HTMLElement>(id: string, type: abstract new () => T = HTMLElement as unknown as abstract new () => T): T {
    const e = document.getElementById(id);
    if (!(e instanceof type))
        throw new Error(`Missing #${id}`);
    return e;
}
const input = (id: string): HTMLInputElement => $(id, HTMLInputElement);
const icons: Readonly<Record<Level, string>> = { stages: '🏗️', workflows: '📄', jobs: '⚙️', steps: '▶️', actions: '🧩' };
const state = {
    shown: new Set<Level>(presets['physical']), expand: new Set<string>(), selected: undefined as string | undefined,
    details: {} as Readonly<Record<string, string>>, scripts: {} as Readonly<Record<string, string>>, expandable: new Set<string>(), config: '', text: '', schema: {} as Schema,
};
let view: View = { x: 0, y: 0, k: 1 }, fitted = false;

// ---- Status ------------------------------------------------------------------------------------------------------
function status(text: string, kind = ''): void {
    $('status').textContent = text;
    $('status').className = kind;
}
function message(text: string, kind = ''): void {
    $('message').textContent = text;
    $('message').className = kind;
}

// ---- Side panel: hide and resize ---------------------------------------------------------------------------------
const root = document.documentElement;
function setSide(visible: boolean): void {
    document.body.classList.toggle('hidden-side', !visible);
    $('toggle-side').setAttribute('aria-expanded', String(visible));
    localStorage.setItem('gha-gen.side', visible ? 'shown' : 'hidden');
}
setSide(!matchMedia('(max-width: 800px)').matches && localStorage.getItem('gha-gen.side') !== 'hidden');
const width = Number(localStorage.getItem('gha-gen.width'));
if (width)
    root.style.setProperty('--side', `${width}px`);
$('toggle-side').onclick = () => { setSide(document.body.classList.contains('hidden-side')); };
$('splitter').addEventListener('pointerdown', e => {
    const splitter = $('splitter');
    splitter.setPointerCapture(e.pointerId);
    splitter.classList.add('dragging');
    const move = (m: PointerEvent): void => {
        const w = Math.min(Math.max(m.clientX, 240), innerWidth * 0.7);
        root.style.setProperty('--side', `${w}px`);
        localStorage.setItem('gha-gen.width', String(Math.round(w)));
    };
    splitter.addEventListener('pointermove', move);
    splitter.addEventListener('pointerup', () => {
        splitter.removeEventListener('pointermove', move);
        splitter.classList.remove('dragging');
    }, { once: true });
});
$('splitter').addEventListener('keydown', e => {
    const current = $('side').getBoundingClientRect().width, step = e.key === 'ArrowLeft' ? -24 : e.key === 'ArrowRight' ? 24 : 0;
    if (step)
        root.style.setProperty('--side', `${Math.max(240, current + step)}px`);
});

// ---- Pan and zoom: drag, wheel/trackpad, pinch, keyboard --------------------------------------------------------
const canvas = $('canvas'), viewport = $('viewport');
let frame = 0;
function apply(next: View = view): void {
    view = next;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
        viewport.style.transform = `translate(${view.x}px,${view.y}px) scale(${view.k})`;
        $('scale', HTMLOutputElement).value = `${Math.round(view.k * 100)}%`;
    });
}
const pan = (dx: number, dy: number): void => { apply({ ...view, x: view.x + dx, y: view.y + dy }); };
function fit(): void {
    const svg = viewport.querySelector('svg');
    if (svg)
        apply(fitView(svg.width.baseVal.value, svg.height.baseVal.value, canvas.getBoundingClientRect()));
}
const centre = (): [number, number] => {
    const b = canvas.getBoundingClientRect();
    return [b.width / 2, b.height / 2];
};
const zoom = (factor: number, [px, py] = centre()): void => { apply(zoomAt(view, px, py, factor)); };
canvas.addEventListener('wheel', e => {
    if (targetOf(e).closest('#details'))
        return;
    e.preventDefault();
    const b = canvas.getBoundingClientRect();
    // Trackpad pinches arrive as wheel events with ctrlKey; plain scrolling pans, like GitHub's run graph.
    if (e.ctrlKey || e.metaKey)
        zoom(wheelZoom(e.deltaY, e.deltaMode), [e.clientX - b.left, e.clientY - b.top]);
    else if (e.shiftKey && !e.deltaX)
        pan(-e.deltaY, 0);
    else
        pan(-e.deltaX, -e.deltaY);
}, { passive: false });
const pointers = new Map<number, [number, number]>();
let moved = 0, pinch: { distance: number; mid: [number, number] } | undefined, pressed: string | undefined;
const targetOf = (e: Event): Element => e.target as Element;
canvas.addEventListener('pointerdown', e => {
    // Controls over the canvas keep their clicks: capturing the pointer would send them to the canvas.
    if (targetOf(e).closest('#zoom, #details, #stale') || e.button !== 0)
        return;
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (pointers.size === 1) {
        moved = 0;
        pressed = targetOf(e).closest<HTMLElement | SVGElement>('[data-block]')?.dataset['block'];
    }
    canvas.classList.add('panning');
});
canvas.addEventListener('pointermove', e => {
    const last = pointers.get(e.pointerId);
    if (!last)
        return;
    const now: [number, number] = [e.clientX, e.clientY];
    pointers.set(e.pointerId, now);
    if (pointers.size === 1) {
        moved += Math.abs(now[0] - last[0]) + Math.abs(now[1] - last[1]);
        pan(now[0] - last[0], now[1] - last[1]);
    }
    else if (pointers.size === 2) {
        const [a, b] = [...pointers.values()] as [[number, number], [number, number]], box = canvas.getBoundingClientRect();
        const distance = Math.hypot(a[0] - b[0], a[1] - b[1]), mid: [number, number] = [(a[0] + b[0]) / 2 - box.left, (a[1] + b[1]) / 2 - box.top];
        if (pinch) {
            pan(mid[0] - pinch.mid[0], mid[1] - pinch.mid[1]);
            zoom(distance / pinch.distance, mid);
        }
        pinch = { distance, mid };
        moved = Infinity;
    }
});
// Captured pointers send clicks to the canvas, so a press that did not move activates the block it started on.
const release = (e: PointerEvent): void => {
    const tap = e.type === 'pointerup' && pointers.size === 1 && moved < 5 ? pressed : undefined;
    pointers.delete(e.pointerId);
    if (pointers.size < 2)
        pinch = undefined;
    if (!pointers.size)
        canvas.classList.remove('panning');
    if (tap)
        select(tap, true);
};
canvas.addEventListener('pointerup', release);
canvas.addEventListener('pointercancel', release);
canvas.addEventListener('dblclick', e => {
    if (!targetOf(e).closest('.node, .cluster, #zoom, #details'))
        fit();
});
canvas.addEventListener('keydown', e => {
    const keys: Readonly<Record<string, () => void>> = {
        '+': () => { zoom(1.25); }, '=': () => { zoom(1.25); }, '-': () => { zoom(0.8); }, 0: fit,
        ArrowLeft: () => { pan(60, 0); }, ArrowRight: () => { pan(-60, 0); }, ArrowUp: () => { pan(0, 60); }, ArrowDown: () => { pan(0, -60); },
    };
    const action = keys[e.key];
    if (action) {
        e.preventDefault();
        action();
    }
});
document.addEventListener('keydown', e => {
    const typing = targetOf(e).closest('input, textarea, select');
    if (e.key === '\\' && !typing)
        setSide(document.body.classList.contains('hidden-side'));
    if (e.key === 'Escape')
        $('details').hidden = true;
    if ((e.key === 'r' || e.key === 'R') && !e.metaKey && !e.ctrlKey && !typing)
        redraw();
});
$('in').onclick = () => { zoom(1.25); };
$('out').onclick = () => { zoom(0.8); };
$('fit').onclick = fit;
$('close-details').onclick = () => {
    $('details').hidden = true;
    state.selected = undefined;
    mark();
};

// ---- Rendering: latest request wins, unchanged diagrams are not redrawn -----------------------------------------
let mermaid: Mermaid | undefined, sequence = 0, drawn = 0, inflight: AbortController | undefined;
// Variables keep TypeScript from resolving the CDN modules, which it cannot.
const mermaidUrl = 'https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs';
const elkUrl = 'https://cdn.jsdelivr.net/npm/@mermaid-js/layout-elk@0/dist/mermaid-layout-elk.esm.min.mjs';
// ELK lays out nested blocks far more compactly than Mermaid's default; without it the page falls back to that default.
const mermaidReady = Promise.all([import(mermaidUrl) as Promise<{ default: Mermaid }>, (import(elkUrl) as Promise<{ default: unknown }>).catch(() => undefined)]).then(([m, elk]) => {
    mermaid = m.default;
    if (elk)
        mermaid.registerLayoutLoaders(elk.default);
    const dark = matchMedia('(prefers-color-scheme: dark)').matches;
    mermaid.initialize({
        startOnLoad: false, securityLevel: 'strict', theme: 'base', ...elk ? { layout: 'elk', elk: { mergeEdges: true, nodePlacementStrategy: 'BRANDES_KOEPF' } } : {},
        themeVariables: { fontFamily: getComputedStyle(document.body).fontFamily, fontSize: '14px', lineColor: dark ? '#6e7681' : '#8c959f', primaryTextColor: dark ? '#e6edf3' : '#1f2328', clusterBkg: 'transparent', clusterBorder: dark ? '#30363d' : '#d0d7de', edgeLabelBackground: 'transparent' },
        flowchart: { curve: 'basis', nodeSpacing: 28, rankSpacing: 56, padding: 14, htmlLabels: true, diagramPadding: 8 },
    });
}, () => { status('Could not load Mermaid from jsDelivr: the graph needs network access', 'error'); });
async function post<T>(path: string, body: unknown, signal?: AbortSignal): Promise<[boolean, T]> {
    const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), ...signal ? { signal } : {} });
    return [r.ok, await r.json() as T];
}
function syncControls(): void {
    for (const button of document.querySelectorAll<HTMLElement>('[data-preset]')) {
        const preset = presets[button.dataset['preset'] ?? ''] ?? [];
        button.setAttribute('aria-pressed', String(preset.length === state.shown.size && preset.every(l => state.shown.has(l))));
    }
    for (const level of levels)
        $(`level-${level}`).setAttribute('aria-pressed', String(state.shown.has(level)));
}
async function update(options: UpdateOptions = {}): Promise<void> {
    syncControls();
    const id = ++sequence;
    inflight?.abort();
    inflight = new AbortController();
    status('Updating…', 'busy');
    let r: Rendered;
    const yaml = $('yaml', HTMLTextAreaElement);
    try {
        [, r] = await post<Rendered>('api/render', { yaml: yaml.value, detail: [...state.shown].join(',') || 'workflows', expand: [...state.expand], ...options.set ? { set: options.set } : {} }, inflight.signal);
    }
    catch (e) {
        if ((e as Error).name !== 'AbortError')
            status('The explorer server is not reachable', 'error');
        return;
    }
    if (id !== sequence)
        return;
    if (r.yaml !== undefined && yaml.value !== r.yaml && document.activeElement !== yaml)
        setYaml(r.yaml);
    if (r.error) {
        status(`⚠️ ${r.error}`, 'error');
        return;
    }
    const config = JSON.stringify(r.config);
    if (config !== state.config) {
        state.config = config;
        rebuildForm(r.config);
    }
    comparison(r);
    const draw = options.draw || input('live').checked || !state.text;
    $('stale').hidden = draw || r.mermaid === state.text;
    if (!draw) {
        status(`${summary(r.stats)} · not redrawn`);
        return;
    }
    state.details = r.details;
    state.scripts = r.scripts;
    state.expandable = new Set(r.expandable);
    await mermaidReady;
    if (!mermaid || id !== sequence)
        return;
    if (r.mermaid !== state.text) {
        // Keep the clicked block where it was on screen.
        const anchor = options.anchor === undefined ? undefined : blockElement(options.anchor)?.getBoundingClientRect();
        const { svg } = await mermaid.render(`graph${drawn++}`, r.mermaid);
        if (id !== sequence)
            return;
        state.text = r.mermaid;
        viewport.innerHTML = svg;
        const element = viewport.querySelector('svg');
        if (element) {
            const box = element.viewBox.baseVal;
            element.setAttribute('width', String(box.width));
            element.setAttribute('height', String(box.height));
            element.removeAttribute('style');
            wire(element);
        }
        $('empty').hidden = true;
        const after = options.anchor === undefined ? undefined : blockElement(options.anchor)?.getBoundingClientRect();
        if (!fitted || options.refit) {
            fit();
            fitted = true;
        }
        else if (anchor && after)
            pan(anchor.left - after.left, anchor.top - after.top);
    }
    mark();
    status(summary(r.stats));
}
const blockElement = (id: string): SVGGElement | undefined => [...viewport.querySelectorAll<SVGGElement>('.node, .cluster')].find(e => blockOf(e.id, Object.keys(state.details)) === id);
function wire(svg: SVGSVGElement): void {
    const ids = Object.keys(state.details);
    for (const element of svg.querySelectorAll<SVGGElement>('.node, .cluster')) {
        const id = blockOf(element.id, ids);
        if (!id)
            continue;
        element.dataset['block'] = id;
        if (state.expandable.has(id))
            element.classList.add('expandable');
        element.setAttribute('tabindex', '0');
        element.setAttribute('role', 'button');
        element.setAttribute('aria-label', title(id) + (state.expandable.has(id) ? ' (press Enter to open or close)' : ''));
        element.addEventListener('keydown', e => {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                e.stopPropagation();
                select(id, true);
            }
        });
    }
}
/** A block's label, without its "▸ n jobs" hint; SVG groups have no innerText, their HTML labels do. */
const title = (id: string): string => {
    const text = blockElement(id)?.querySelector<HTMLElement>('.nodeLabel')?.innerText;
    return text ? label(text) : id;
};
function mark(): void {
    for (const element of viewport.querySelectorAll('.selected'))
        element.classList.remove('selected');
    if (state.selected)
        blockElement(state.selected)?.classList.add('selected');
}
/** Show a block's YAML and open or close it by one level, leaving every other block as it is. */
function select(id: string, toggle: boolean): void {
    state.selected = id;
    $('details-title').textContent = title(id);
    $('details-yaml').innerHTML = highlight(state.details[id] ?? '');
    $('details-scripts').replaceChildren(...scriptsIn(state.details[id] ?? '', state.scripts).map(([path, script]) => {
        const code = element('pre', {});
        code.innerHTML = highlightBash(script);
        return element('section', { className: 'script' }, element('h4', { textContent: `📜 ${path}` }), code);
    }));
    $('details').hidden = false;
    mark();
    if (toggle && state.expandable.has(id)) {
        if (!state.expand.delete(id))
            state.expand.add(id);
        void update({ anchor: id, draw: true });
    }
}

/**
 * Edits apply to the configuration the server last answered with, so they wait for one another: otherwise an edit made
 * before the previous one is answered would be sent without it, and lost.
 */
let edits = Promise.resolve();
function edit(options: UpdateOptions): void {
    edits = edits.then(() => update(options));
}

// ---- Toolbar -----------------------------------------------------------------------------------------------------
for (const level of levels) {
    const button = Object.assign(document.createElement('button'), { id: `level-${level}`, textContent: `${icons[level]} ${level}`, title: `Show ${level}` });
    button.onclick = () => {
        if (!state.shown.delete(level))
            state.shown.add(level);
        state.expand.clear();
        void update({ refit: true, draw: true });
    };
    $('levels').append(button);
}
for (const button of document.querySelectorAll<HTMLElement>('[data-preset]'))
    button.onclick = () => {
        state.shown = new Set(presets[button.dataset['preset'] ?? '']);
        state.expand.clear();
        void update({ refit: true, draw: true });
    };

// ---- What-if form: every key of the schema, set or not; unset ones show their defaults --------------------------
const opened = new Map<string, boolean>();
function element<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]>, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
    const e = Object.assign(document.createElement(tag), props);
    e.append(...children);
    return e;
}
function rebuildForm(config: unknown): void {
    const active = document.activeElement;
    const focused = active instanceof HTMLElement && active.closest('#form') ? active.dataset['path'] : undefined;
    $('form').replaceChildren(...state.schema.properties ? entries(state.schema, config, []) : [element('p', { className: 'note', textContent: 'No schema' })]);
    if (focused)
        $('form').querySelector<HTMLElement>(`[data-path="${CSS.escape(focused)}"]`)?.focus();
}
/** The fields of an object or array: schema keys first, then the others it holds. */
function entries(schema: Schema, value: unknown, path: readonly Key[]): HTMLElement[] {
    if (Array.isArray(value))
        return value.map((v: unknown, i) => node(String(i), schema.items ?? {}, v, true, [...path, i], true));
    const own = schema.properties ?? {}, extra = isObject(schema.additionalProperties) ? schema.additionalProperties as Schema : {};
    const held = isObject(value) ? value : {};
    return [...new Set([...Object.keys(own), ...Object.keys(held)])].map(k => node(k, own[k] ?? extra, held[k], Object.hasOwn(held, k), [...path, k], (schema.required ?? []).includes(k)));
}
function node(key: string, declared: Schema, value: unknown, present: boolean, path: readonly Key[], required: boolean): HTMLElement {
    const f = field(state.schema, declared, value, present), id = path.join('.');
    const hint = id + (f.description ? ` — ${f.description}` : '') + (present ? '' : ` · not set${f.shown === undefined ? '' : `, default ${JSON.stringify(f.shown)}`}`);
    const reset = present && !required
        ? [element('button', { className: 'reset', type: 'button', textContent: '×', title: `Unset ${id}: fall back to the default`, onclick: e => {
                e.preventDefault();
                edit({ set: { path, delete: true } });
            } })]
        : [];
    if (f.type === 'group') {
        const group = element('details', { className: `field-group${present ? '' : ' default'}`, open: opened.get(id) ?? (present && path.length < 2) },
            element('summary', { textContent: key + (Array.isArray(f.shown) ? ` [${f.shown.length}]` : ''), title: hint }, ...reset), ...entries(f.schema, f.shown, path));
        group.ontoggle = () => opened.set(id, group.open);
        return group;
    }
    const name = element('span', { textContent: key, title: hint });
    if (f.type === 'unset')
        return element('div', { className: 'field default' }, name, element('span', { className: 'unset', textContent: 'not set · edit the YAML', title: hint }), ...reset);
    const control = inputFor(f.type, f.schema, f.shown, f.fallback, present ? value : undefined);
    control.dataset['path'] = id;
    control.onchange = () => {
        const change = parse(f.type, control instanceof HTMLInputElement && control.type === 'checkbox' ? control.checked : control.value);
        edit({ set: { path, ...change } });
    };
    return element('label', { className: `field${present ? '' : ' default'}`, title: hint }, name, control, ...reset);
}
const text = (v: unknown): string => Array.isArray(v) ? v.map(String).join(', ') : typeof v === 'string' || typeof v === 'number' ? String(v) : '';
function inputFor(type: FieldType, schema: Schema, shown: unknown, fallback: unknown, value: unknown): HTMLInputElement | HTMLSelectElement {
    if (type === 'enum')
        return element('select', {}, ...shown === undefined ? [element('option', { value: '', textContent: '— not set —' })] : [],
            ...(schema.enum ?? []).map(v => element('option', { value: v, textContent: v + (v === fallback ? ' (default)' : ''), selected: v === shown })));
    if (type === 'boolean')
        return element('input', { type: 'checkbox', checked: shown === true });
    return element('input', { type: type === 'number' ? 'number' : 'text', value: text(value), placeholder: shown === undefined ? 'not set' : text(shown) || JSON.stringify(shown) });
}
input('show-defaults').onchange = () => $('form').classList.toggle('hide-defaults', !input('show-defaults').checked);

// ---- Strategies: how parallel CI would be under each -------------------------------------------------------------
const columns = [['jobs', 'Jobs in the CI workflows'], ['runners', 'Runners, one per job or matrix cell'], ['waves', 'Waves: the longest chain of jobs waiting for one another'], ['widest', 'Runners in the widest wave; jobs taking unequal times can overlap more']] as const;
function comparison(r: Rendered): void {
    const fewest = best(r.compare);
    $('compare').replaceChildren(
        element('thead', {}, element('tr', {}, element('th', { textContent: 'strategy' }), ...columns.map(([c, t]) => element('th', { textContent: c, title: t })))),
        element('tbody', {}, ...Object.entries(r.compare).map(([name, s]) => {
            const row = element('tr', { className: name === r.strategy ? 'current' : '', title: `Try execution.strategy: ${name}` },
                element('td', { textContent: name }), ...'error' in s
                    ? [element('td', { className: 'error', colSpan: 4, textContent: s.error })]
                    : columns.map(([c]) => element('td', { textContent: String(s[c]), className: c !== 'widest' && s[c] === fewest[c] ? 'best' : '' })));
            row.onclick = () => { edit({ set: { path: ['execution', 'strategy'], value: name }, draw: true, refit: true }); };
            return row;
        })));
}

// ---- Configuration text, saving ----------------------------------------------------------------------------------
/** Colour the editor's text in the layer under it (a final newline keeps an empty last line), and keep both aligned. */
function align(): void {
    const editor = $('yaml', HTMLTextAreaElement), layer = $('yaml-colours');
    layer.scrollTop = editor.scrollTop;
    layer.scrollLeft = editor.scrollLeft;
}
function colour(): void {
    $('yaml-colours').innerHTML = `${highlight($('yaml', HTMLTextAreaElement).value)}\n`;
    align();
}
function setYaml(text: string): void {
    $('yaml', HTMLTextAreaElement).value = text;
    colour();
}
$('yaml').addEventListener('scroll', align);
let timer: ReturnType<typeof setTimeout> | undefined;
$('yaml').addEventListener('input', () => {
    colour();
    clearTimeout(timer);
    timer = setTimeout(() => { void update(); }, 250);
});
interface Saved { readonly saved?: string; readonly changed: readonly string[]; readonly error?: string }
async function save(generate: boolean, config: boolean): Promise<void> {
    message(generate ? 'Regenerating the workflows…' : 'Saving…');
    await edits;
    const [ok, r] = await post<Saved>('api/save', { yaml: $('yaml', HTMLTextAreaElement).value, generate, config });
    if (!ok) {
        message(`⚠️ ${r.error ?? 'Not saved'}`, 'error');
        return;
    }
    const changes = r.changed.length ? `\n${r.changed.join('\n')}` : '\nworkflows already up to date';
    message(`✓ ${r.saved ? `Saved ${r.saved}` : 'Configuration not saved'}${generate ? changes : ''}`, 'ok');
}
function redraw(): void { void update({ draw: true }); }
$('redraw').onclick = redraw;
$('stale-redraw').onclick = redraw;
$('regenerate').onclick = () => { void save(true, input('with-config').checked); };
$('both').onclick = () => {
    redraw();
    void save(true, input('with-config').checked);
};
$('save').onclick = () => { void save(false, true); };
input('live').checked = localStorage.getItem('gha-gen.live') !== 'off';
input('live').onchange = () => {
    localStorage.setItem('gha-gen.live', input('live').checked ? 'on' : 'off');
    if (input('live').checked)
        redraw();
};
async function load(): Promise<void> {
    const current = await (await fetch('api/state')).json() as { yaml: string; path: string; schema?: Schema };
    $('file').textContent = `📝 ${current.path}`;
    $('config-name').textContent = current.path;
    state.schema = current.schema ?? {};
    setYaml(current.yaml);
    state.config = '';
    message('');
    await update({ draw: true });
}
$('reload').onclick = () => { void load(); };
addEventListener('resize', () => {
    if (!pointers.size)
        apply();
});
void load();
