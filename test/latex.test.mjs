// LaTeX documents: variants of one source differ through TeX macros, and each has its own file name.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compile, generateFiles } from '../dist/api/index.js';
import { bashMajor, simulateGenerated } from './support/simulator.mjs';

const config = (documents, extra = {}) => ({ schemaVersion: 1, profile: 'latex-paper', branches: { stable: ['main'] }, options: { documents }, ...extra });
const latexmk = c => compile(c).tasks.map(t => t.operations.find(o => o.command?.startsWith('latexmk')).command);
// Writes what each run would produce, like latexmk: files are named after -jobname, else after the source.
const latexmkStub = `job=; pre=; for a in "$@"; do case "$a" in -outdir=*) d="\${a#-outdir=}";; -jobname=*) job="\${a#-jobname=}";; -usepretex=*) pre="\${a#-usepretex=}";; esac; done
root="\${!#}"; stem="\${root##*/}"; job="\${job:-\${stem%.tex}}"; mkdir -p "$d"; printf '%s' "$pre" > "$d/$job.pdf"; echo "Output written on x (1 page, 9 bytes)." > "$d/$job.log"`;

test('macros are defined before the document is read, whatever they contain', () => {
  const [anonymous, final] = latexmk(config([
    { id: 'anonymous', root: 'main.tex', macros: { anonymous: 'true', venue: 'Conf \'26 \\& more' } },
    { id: 'main', root: 'main.tex' },
  ]));
  assert.ok(anonymous.includes('-usepretex=\'\\def\\anonymous{true}\\def\\venue{Conf \'"\'"\'26 \\& more}\''), anonymous);
  assert.ok(!final.includes('-usepretex'));
  for (const macros of [{ 'not a macro': '1' }, { x1: '1' }, { x: 'a"b' }, { x: '$(id)' }, { x: '`id`' }, { x: 'a}\\input{b' }, { x: 'two\nlines' }, { x: 1 }, []])
    assert.throws(() => compile(config([{ id: 'main', root: 'main.tex', macros }])), /macro/, JSON.stringify(macros));
});

test('variants of one source get files named after them', () => {
  assert.match(latexmk(config([{ id: 'camera-ready', root: 'src/main.tex' }]))[0], /-jobname=camera-ready .*src\/main\.tex$/);
  assert.doesNotMatch(latexmk(config([{ id: 'main', root: 'src/main.tex' }]))[0], /-jobname/);
});

test('one release can carry every variant of a source', t => {
  if (bashMajor < 4) return t.skip('timestamp release script needs bash >= 4');
  const files = generateFiles(config([{ id: 'anonymous', root: 'main.tex', macros: { anonymous: 'true' }, maxPages: 2 }, { id: 'final', root: 'main.tex', maxPages: 2 }],
    { release: { provider: 'timestamp', artifact: ['project_anonymous_pdfs', 'project_final_pdfs'] } }));
  const run = simulateGenerated(files, { event: 'push', ref: 'refs/heads/main', files: { 'main.tex': '' }, commands: { sudo: 'exit 0', latexmk: latexmkStub, date: 'echo 2026.12.04-10-00-00', gh: 'case "$*" in *created_at*) echo 2026-12-04T10:00:00Z;; "release create"*) exit 0;; *) exit 1;; esac' } });
  assert.equal(run.jobs.release.result, 'success', JSON.stringify(run.jobs.release.steps.map(s => s.log)));
  const created = run.calls.find(c => c.startsWith('gh release create'));
  assert.match(created, /anonymous\.pdf/);
  assert.match(created, /final\.pdf/);
});

test('jobs install what their backend needs and the runner lacks', () => {
  const script = (profile, options = {}) => compile({ schemaVersion: 1, profile, options }).tasks[0].setup[0].run;
  for (const profile of ['latex-paper', 'latex-proposal']) {
    assert.match(script(profile), / latexmk /);
    assert.doesNotMatch(script(profile), / make\b/);
  }
  assert.match(script('latex-proposal', { apt: ['make'] }), / make$/);
  // Android alone frees what the TeX Live image lacks; the other toolchains take time to delete.
  assert.equal(script('latex-presentation', { backend: 'danysk' }), 'sudo rm -rf /usr/local/lib/android');
});
