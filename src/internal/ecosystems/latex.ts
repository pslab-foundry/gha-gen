import type { EcosystemModule } from '../../api/configuration.js';
import type { Operation } from '../../api/task.js';
import { choice, commands, env, id, keys, object, path, runnerList, setup, string, strings, token } from '../compiler/input.js';
import { artifacts, command, task } from './common.js';
import { shQuote } from '../compiler/lowering.js';
/** `\def`s of a document's macros. The code reaches TeX through latexmk and a shell, so characters special to them are rejected. */
function definitions(raw: unknown): string {
    return Object.entries(object(raw ?? {}, 'document macros')).map(([name, v]) => {
        const value = typeof v === 'string' ? v : undefined;
        let depth = 0;
        const balanced = Array.from(value ?? '').every(ch => (depth += ch === '{' ? 1 : ch === '}' ? -1 : 0) >= 0) && depth === 0;
        if (!/^[A-Za-z]+$/.test(name) || value === undefined || !balanced || /["$`%#\r\n]|\\\\/.test(value))
            throw new Error(`document macro ${name}: names are letters only, and values strings with balanced braces and without ", $, \`, %, #, \\\\ or line breaks`);
        return `\\def\\${name}{${value}}`;
    }).join('');
}
export const latexModule: EcosystemModule = {
    profiles: ['latex-paper', 'latex-proposal', 'latex-presentation'],
    contribute(c) {
        const o = c.options;
        keys(o, ['backend', 'runner', 'command', 'documents', 'apt', 'preprocess', 'artifacts', 'setup'], 'LaTeX options');
        const backend = choice(o['backend'], 'LaTeX backend', ['make', 'latexmk', 'danysk'] as const, c.profile === 'latex-proposal' ? 'make' : 'latexmk');
        const runner = runnerList([string(o['runner'], 'LaTeX runner', 'ubuntu-latest')], 'LaTeX runner', [])[0]!;
        if (!runner.startsWith('ubuntu'))
            throw new Error('Built-in LaTeX backends require an Ubuntu runner');
        // The DanySK action's TeX Live image takes 20 GB, and a fresh hosted runner has 14 free: Android gives back 12.
        const install = backend === 'danysk' ? [{ name: 'Free disk space for the TeX Live image', shell: 'bash', run: 'sudo rm -rf /usr/local/lib/android' }] : [{ name: 'Install TeX dependencies', shell: 'bash', run: 'sudo apt-get update && sudo apt-get install -y --no-install-recommends ' + strings(o['apt'], 'apt packages', ['latexmk', 'texlive-latex-base', 'texlive-latex-recommended', 'texlive-latex-extra', 'texlive-fonts-recommended']).map(s => token(s, 'apt package')).join(' ') }];
        const preprocess = commands(o['preprocess'], 'preprocess', [], true);
        const setupSteps = [...install, ...setup(o['setup'], 'LaTeX setup'), ...preprocess.map(({ run, name }, i) => ({ name: name ?? (preprocess.length > 1 ? `Preprocess (${i + 1})` : 'Preprocess'), run, shell: 'bash', 'working-directory': c.path }))];
        if (backend === 'danysk') {
            if (c.path !== '.')
                throw new Error('DanySK LaTeX discovery scans repository root; use another backend in subdirectories');
            if (o['documents'] !== undefined || o['command'] !== undefined || o['apt'] !== undefined)
                throw new Error('DanySK LaTeX backend uses automatic discovery, not explicit documents or apt');
            return [task(c, 'build', runner, 'latex', [{ kind: 'steps', steps: [{ name: 'Compile LaTeX documents', uses: c.action('latex') }] }, command(c, `set -euo pipefail
output=build/gha-gen-pdfs
mkdir -p "$output"
count=0
while IFS= read -r tex; do
  [ -n "$tex" ] || continue
  pdf="\${tex%.*}.pdf"
  relative="\${pdf#./}"
  # The compiler may emit absolute paths in the checkout.
  relative="\${relative#"$GITHUB_WORKSPACE/"}"
  case "$relative" in /*|../*|*/../*|*/..|..) echo 'Unsafe compiler output' >&2; exit 1;; esac
  [ -f "$relative" ] || { echo "Missing compiled PDF: $relative" >&2; exit 1; }
  mkdir -p "$output/$(dirname "$relative")"
  cp -- "$relative" "$output/$relative"
  count=$((count+1))
done <<< "\${LATEX_SUCCESSES:-}"
[ "$count" -gt 0 ] || { echo 'No compiled PDFs reported' >&2; exit 1; }`, undefined, 'Collect compiled PDFs'), ...artifacts(c, o['artifacts'] ?? [{ name: `${c.id}_pdfs`, paths: ['build/gha-gen-pdfs/**/*.pdf'] }])], { setup: setupSteps, setupKey: `latex:${c.path}:${backend}` })];
        }
        if (backend === 'make') {
            if (o['documents'] !== undefined)
                throw new Error('Make backend delegates document selection to the command');
            return [task(c, 'build', runner, 'latex', [command(c, string(o['command'], 'LaTeX command', 'make ci')), ...artifacts(c, o['artifacts'] ?? [{ name: `${c.id}_pdfs`, paths: ['build/**/*.pdf'] }])], { setup: setupSteps, setupKey: `latex:${c.path}:${backend}` })];
        }
        if (o['command'] !== undefined)
            throw new Error('Use make or generic profile for custom commands');
        const docs = o['documents'] ?? [{ id: 'main', root: 'main.tex' }];
        if (!Array.isArray(docs) || !docs.length)
            throw new Error('documents: expected nonempty array');
        if (o['artifacts'] !== undefined)
            throw new Error('Explicit latexmk variants upload separate artifacts; use make for custom artifacts');
        return docs.map(raw => {
            const d = object(raw, 'document');
            keys(d, ['id', 'root', 'env', 'macros', 'maxPages'], 'document');
            const name = id(d['id'], 'document id');
            const root = path(d['root'], 'document root');
            if (!root.endsWith('.tex') || root.startsWith('-'))
                throw new Error('document root must be a .tex path');
            const stem = root.split('/').pop()!.slice(0, -'.tex'.length), macros = definitions(d['macros']);
            // Files are named after the document, not the source that variants share.
            const flags = [...(stem === name ? [] : [`-jobname=${name}`]), ...(macros ? [`-usepretex=${shQuote(macros)}`] : [])].map(f => `${f} `).join('');
            const ops: Operation[] = [command(c, `latexmk -pdf -file-line-error -halt-on-error -interaction=nonstopmode -outdir=build/${name} ${flags}${root}`, env(d['env'], 'document environment'), `Compile ${root}`), ...artifacts(c, [{ name: `${c.id}_${name}_pdfs`, paths: [`build/${name}/*.pdf`] }])];
            if (d['maxPages'] !== undefined) {
                if (typeof d['maxPages'] !== 'number' || !Number.isInteger(d['maxPages']) || d['maxPages'] < 1)
                    throw new Error('maxPages must be a positive integer');
                // TeX hard-wraps log lines without adding characters, so joining lines restores the summary.
                const log = `build/${name}/${name}.log`;
                ops.push(command(c, `log=${shQuote(log)}
pages=$(tr -d '\\r\\n' < "$log" | grep -oE '\\([0-9]+ pages?, [0-9]+ bytes\\)' | tail -n 1 | grep -oE '[0-9]+' | head -n 1)
[ -n "$pages" ] || { echo "::error::${name}: page count not found in $log"; exit 1; }
echo "::notice::${name}: $pages pages (limit ${d['maxPages']})"
[ "$pages" -le ${d['maxPages']} ] || { echo "::error::${name} has $pages pages; the limit is ${d['maxPages']}"; exit 1; }`, undefined, 'Check page limit'));
            }
            return task(c, 'build', runner, 'latex', ops, { setup: setupSteps, setupKey: `latex:${c.path}:${backend}`, variant: { family: name, kind: 'doc', slug: name } });
        });
    },
};
