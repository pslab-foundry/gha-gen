/** The explorer's browser logic that needs no DOM: the schema form, the view maths and the labels. */

/** The subset of JSON Schema the configuration schema uses. */
export interface Schema {
    readonly $ref?: string;
    readonly $defs?: Readonly<Record<string, Schema>>;
    readonly type?: string | readonly string[];
    readonly enum?: readonly string[];
    readonly const?: unknown;
    readonly default?: unknown;
    readonly description?: string;
    readonly properties?: Readonly<Record<string, Schema>>;
    readonly additionalProperties?: Schema | boolean;
    readonly items?: Schema;
    readonly oneOf?: readonly Schema[];
    readonly required?: readonly string[];
}
export const isObject = (v: unknown): v is Readonly<Record<string, unknown>> => v !== null && typeof v === 'object' && !Array.isArray(v);

/** `schema` with its references followed into `root`'s definitions. */
export function resolve(root: Schema, schema: Schema | undefined): Schema {
    let s = schema;
    while (s?.$ref)
        s = root.$defs?.[s.$ref.split('/').pop() ?? ''];
    return s ?? {};
}
/** For a choice of shapes, the one a value fits: by its constant properties, or by its type. Without a value, none. */
export function shapeOf(root: Schema, schema: Schema, value: unknown): Schema {
    const s = resolve(root, schema);
    if (!s.oneOf || s.properties)
        return s;
    if (value === undefined)
        return {};
    const fits = (o: Schema): boolean => o.type === 'object'
        ? isObject(value) && Object.entries(o.properties ?? {}).every(([k, p]) => p.const === undefined || value[k] === p.const)
        && (o.additionalProperties !== false || Object.keys(value).every(k => Object.hasOwn(o.properties ?? {}, k)))
        : o.type === 'array' ? Array.isArray(value) : typeof o.type === 'string' && typeof value === o.type;
    return s.oneOf.map(o => resolve(root, o)).find(fits) ?? {};
}

/** How a key is edited: a choice, a switch, a number, a comma-separated list, a group of keys, text, or only in the YAML. */
export type FieldType = 'enum' | 'boolean' | 'number' | 'list' | 'group' | 'text' | 'unset';
export interface Field {
    readonly type: FieldType;
    /** The shape of the shown value. */
    readonly schema: Schema;
    /** The value set, or else the default. */
    readonly shown: unknown;
    readonly fallback: unknown;
    readonly description: string | undefined;
}
const isScalar = (v: unknown): boolean => !isObject(v) && !Array.isArray(v);
/** A key of the configuration, set (`present`) or not; a reference may carry its own default and description. */
export function field(root: Schema, declared: Schema, value: unknown, present: boolean): Field {
    const fallback = declared.default ?? resolve(root, declared).default, shown = present ? value : fallback;
    const schema = shapeOf(root, declared, shown), description = declared.description ?? schema.description;
    // Elements holding commas would not survive comma-separated editing: they are edited one by one.
    const commas = Array.isArray(shown) && shown.some(v => typeof v === 'string' && v.includes(','));
    const scalarList = !commas && schema.type === 'array' && !['object', 'array'].includes(String(resolve(root, schema.items).type));
    const type: FieldType = schema.enum
        ? 'enum'
        : typeof shown === 'boolean' || schema.type === 'boolean'
            ? 'boolean'
            : typeof shown === 'number' || schema.type === 'integer' || schema.type === 'number'
                ? 'number'
                : scalarList || (!commas && Array.isArray(shown) && shown.every(isScalar))
                    ? 'list'
                    : isObject(shown) || Array.isArray(shown) || schema.properties
                        ? 'group'
                        : schema.type === 'string' || typeof shown === 'string' ? 'text' : 'unset';
    return { type, schema, shown, fallback, description };
}
/** The edit an input asks for: a value, or unsetting the key when emptied. */
export function parse(type: FieldType, raw: string | boolean): { readonly value: unknown } | { readonly delete: true } {
    if (typeof raw === 'boolean')
        return { value: raw };
    const text = raw.trim();
    if (type === 'list') {
        const items = text.split(',').map(v => v.trim()).filter(Boolean);
        return items.length ? { value: items } : { delete: true };
    }
    if (!text)
        return { delete: true };
    return { value: type === 'number' ? Number(text) : text };
}

/** Pan and zoom: the graph is drawn at `k` times its size, its corner at (`x`, `y`). */
export interface View { readonly x: number; readonly y: number; readonly k: number }
/** Zoom by `factor` around (`px`, `py`), which stays where it is; between 8% and 400%. */
export function zoomAt(view: View, px: number, py: number, factor: number): View {
    const k = Math.min(Math.max(view.k * factor, 0.08), 4);
    return { x: px - (px - view.x) * (k / view.k), y: py - (py - view.y) * (k / view.k), k };
}
/** The view showing a `width` × `height` graph whole and centred in `box`, never enlarged past 125%. */
export function fit(width: number, height: number, box: { readonly width: number; readonly height: number }): View {
    const k = Math.min((box.width - 48) / width, (box.height - 80) / height, 1.25);
    return { x: (box.width - width * k) / 2, y: Math.max(24, (box.height - height * k) / 2), k };
}
/** The zoom factor of a ctrl+wheel or trackpad pinch: line deltas count as 20 pixels, and each event moves 40 at most. */
export const wheelZoom = (deltaY: number, deltaMode: number): number => Math.exp(-Math.max(-40, Math.min(40, deltaY * (deltaMode ? 20 : 1))) * 0.01);

/** The block an SVG element draws: nodes embed their id in `flowchart-<id>-<n>`, clusters carry it, else the longest id it contains. */
export function blockOf(elementId: string, ids: readonly string[]): string | undefined {
    const id = /flowchart-(.+)-\d+$/.exec(elementId)?.[1] ?? elementId;
    return ids.includes(id) ? id : ids.toSorted((a, b) => b.length - a.length).find(k => elementId.includes(k));
}
/** A block's title from its label: its lines, without the "▸ n jobs" hint. */
export const label = (text: string): string => text.split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('▸')).join(' · ');

/** How parallel a CI run is (see the graph's `parallelism`). */
export interface Stats { readonly jobs: number; readonly runners: number; readonly waves: number; readonly widest: number }
/** The fewest jobs, runners and waves among the strategies that compile; a wider wave is not better or worse. */
export function best(compare: Readonly<Record<string, Stats | { readonly error: string }>>): Partial<Record<'jobs' | 'runners' | 'waves', number>> {
    const ok = Object.values(compare).filter((s): s is Stats => !('error' in s));
    return Object.fromEntries((['jobs', 'runners', 'waves'] as const).map(c => [c, Math.min(...ok.map(s => s[c]))]));
}
export const summary = (s: Stats): string => `${s.jobs} jobs · ${s.runners} runners · ${s.waves} waves · ${s.widest} in the widest wave`;

// ---- Syntax colouring: YAML, with `run` blocks as Bash ------------------------------------------------------------
const escapeHtml = (s: string): string => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
// ponytail: line-by-line regexes, not parsers: multi-line strings and flow collections are coloured only roughly.
const yamlTokens = /(?<comment>(?<=^|\s)#.*)|(?<expr>\$\{\{.*?\}\})|(?<key>(?<=^\s*(?:-\s+)?)(?!-\s)[^\s:#'"{}[\],][^:#]*?(?=:(?:\s|$)))|(?<string>"(?:[^"\\]|\\.)*"|'(?:[^']|'')*')|(?<literal>(?<=:\s+|^\s*-\s+|[[{,]\s*)(?:true|false|null|~|-?\d+(?:\.\d+)?)(?=\s*(?:$|[,\]}#])))|(?<block>[|>][-+]?\d?(?=\s*(?:#.*)?$))/g;
const bashTokens = /(?<comment>(?<=^|\s)#.*)|(?<expr>\$\{\{.*?\}\})|(?<string>"(?:[^"\\]|\\.)*"|'[^']*')|(?<variable>\$(?:\{[^}]*\}|\w+|[?@#$!*-]))|(?<keyword>(?<![\w-])(?:if|then|elif|else|fi|for|while|until|do|done|case|esac|in|function|return|exit|export|local|set|shift)(?![\w-]))/g;
/** A block scalar's header: its key, if any, and the column the key starts at. */
const blockHeader = /^(\s*(?:-\s+)?)(?:([^\s:#][^:#]*?):\s+)?[|>][-+]?\d?\s*(?:#.*)?$/;
/** A one-line command: `run:` and its script. */
const runLine = /^(\s*(?:-\s+)?run:\s+)(.*)$/;
const span = (kind: string, text: string): string => `<span class="hl-${kind}">${escapeHtml(text)}</span>`;
/** `line` as HTML, each match of `tokens` in a span named after the group that matched it. */
function paint(line: string, tokens: RegExp): string {
    let html = '', last = 0;
    for (const m of line.matchAll(tokens)) {
        const [kind = '', text = m[0]] = Object.entries(m.groups as Record<string, string | undefined> | undefined ?? {}).find(([, v]) => v !== undefined) ?? [];
        html += escapeHtml(line.slice(last, m.index)) + span(kind, text);
        last = m.index + m[0].length;
    }
    return html + escapeHtml(line.slice(last));
}
/** YAML as HTML with `hl-*` spans; the scripts of `run` blocks are coloured as Bash, other block scalars as text. */
export function highlight(yaml: string): string {
    let block: { indent: number; bash: boolean } | undefined;
    return yaml.split('\n').map(line => {
        const indent = line.length - line.trimStart().length;
        if (block && (!line.trim() || indent > block.indent))
            return block.bash ? paint(line, bashTokens) : line && span('block', line);
        const header = blockHeader.exec(line);
        block = header ? { indent: header[1]!.length, bash: header[2] === 'run' } : undefined;
        const command = header ? undefined : runLine.exec(line);
        return command ? paint(command[1]!, yamlTokens) + paint(command[2]!, bashTokens) : paint(line, yamlTokens);
    }).join('\n');
}
/** A shell script as HTML with `hl-*` spans. */
export const highlightBash = (script: string): string => script.split('\n').map(line => paint(line, bashTokens)).join('\n');
/** The scripts that `yaml` runs by path, in order and once each; paths without a script are left out. */
export function scriptsIn(yaml: string, scripts: Readonly<Record<string, string>>): [string, string][] {
    const paths = new Set(yaml.match(/\.github\/scripts\/(?:gha-gen\/)?[\w.-]+/g));
    return [...paths].flatMap(path => scripts[path] === undefined ? [] : [[path, scripts[path]]]);
}
