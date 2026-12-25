import type { Job } from '../../api/workflow.js';
import { expression } from '../../api/workflow.js';
import { keys, object, strings } from './input.js';
/** Return true unless a complete nonempty file list is positively classified as ignored. */
export function selectValidation(files: unknown, ignore: readonly string[]): boolean {
    if (!Array.isArray(files) || files.length === 0 || files.length >= 300)
        return true;
    function ignored(p: unknown): boolean {
        return typeof p === 'string' && ignore.some(pattern =>
            pattern.endsWith('/**') ? p.startsWith(pattern.slice(0, -2)) : p === pattern);
    }
    return (files as unknown[]).some(entry => {
        if (typeof entry !== 'object' || entry === null)
            return true;
        const f = entry as { filename?: unknown; status?: unknown; previous_filename?: unknown };
        const unknownOrigin = f.status === 'renamed' && typeof f.previous_filename !== 'string';
        const relevantOrigin = f.previous_filename !== undefined && !ignored(f.previous_filename);
        return !ignored(f.filename) || unknownOrigin || relevantOrigin;
    });
}
// The gate's program. TASKS maps task ids to [job, stage, row, column]; JOBS maps job ids to names. Node reads it from
// a quoted heredoc, so it holds no template literals, and stays readable in the generated script.
const gateStart = String.raw`const fs = require("node:fs");
const { env, exit } = process;
const publish = lines => {
  console.log(lines.join("\n"));
  fs.appendFileSync(env.GITHUB_STEP_SUMMARY, lines.join("\n") + "\n");
};`;
const gateDeferral = String.raw`
// The run of a pull request from this repository defers to that of the branch push, which validates the same commits.
if (env.TEAM === "true") {
  publish(["## CI ⏭ validated on push", "", "This pull request comes from a branch of this repository: the branch push run validates it."]);
  exit(0);
}`;
const gateSummary = String.raw`
const jobs = JSON.parse(env.NEEDS);      // job -> { result, outputs }
const tasks = JSON.parse(env.TASKS);     // task -> [job, stage, row, column] in the summary
const jobNames = JSON.parse(env.JOBS);
CHANGES
// The records that jobs uploaded (see report-task.sh). None is there when validation was skipped.
const results = {};
try {
  for (const file of fs.readdirSync(env.REPORTS).filter(f => f.endsWith(".json"))) {
    const record = JSON.parse(fs.readFileSync(env.REPORTS + "/" + file, "utf8"));
    results[record.task] = record.result;
  }
} catch {}

// Passed tests out of those run, counted in the JUnit files of a task: " 12/12", or nothing without such files.
const count = (xml, tag) => xml.split("<" + tag).length - 1;
const tests = task => {
  const dir = env.REPORTS + "/" + task + ".junit";
  if (!fs.existsSync(dir)) return "";
  let all = 0, failed = 0, skipped = 0;
  for (const file of fs.readdirSync(dir)) {
    const xml = fs.readFileSync(dir + "/" + file, "utf8");
    all += count(xml, "testcase");
    failed += count(xml, "failure") + count(xml, "error");
    skipped += count(xml, "skipped");
  }
  return " " + (all - failed - skipped) + "/" + (all - skipped);
};
const icons = {
  success: "✅", failure: "❌", skipped: "⏭ skipped", cancelled: "🚫 cancelled",
  "expected-failure": "⚠️ expected failure", "unexpected-pass": "⚠️ unexpected pass",
};
const show = result => icons[result] ?? result ?? "–";

// One table per stage: platforms by variants, or a single line for a stage with one plain task.
const failed = Object.values(jobs).filter(j => !["success", "skipped"].includes(j.result)).length;
const out = ["## CI " + (failed ? "❌ " + failed + " failed job" + (failed > 1 ? "s" : "") : "✅"), ""];
const stages = {};
if (Object.keys(results).length)
  for (const [task, [job, stage, row, column]] of Object.entries(tasks)) (stages[stage] ??= []).push({ task, row, column });
for (const [stage, list] of Object.entries(stages)) {
  const cell = entry => entry ? show(results[entry.task] ?? "not reported") + tests(entry.task) : "";
  const rows = [...new Set(list.map(e => e.row))], columns = [...new Set(list.map(e => e.column))];
  if (list.length === 1 && !rows[0] && !columns[0]) {
    out.push("**" + stage + "** " + cell(list[0]), "");
    continue;
  }
  const line = cells => "| " + cells.join(" | ") + " |";
  out.push("**" + stage + "**", "", line([" ", ...columns.map(c => c || "Result")]), "|" + "---|".repeat(columns.length + 1));
  for (const row of rows) out.push(line([row, ...columns.map(c => cell(list.find(e => e.row === row && e.column === c)))]));
  out.push("");
}
// Then the jobs without tasks, or all of them when no task was reported.
const covered = new Set(Object.keys(stages).length ? Object.values(tasks).map(([job]) => job) : []);
for (const [id, job] of Object.entries(jobs))
  if (!covered.has(id)) out.push("**" + (jobNames[id] ?? id) + "** " + show(job.result), "");
publish(out);
`;
const gateDetection = String.raw`
// Change detection decides what the other jobs must be: successful, or skipped.
const changes = jobs.changes;
delete jobs.changes;
`;
const gateVerdict = String.raw`
const verdicts = Object.values(jobs).map(j => j.result);
if (!verdicts.length || verdicts.some(r => r !== EXPECTED)) exit(1);`;
const gateValidity = String.raw`
const run = changes?.outputs?.run;
if (changes?.result !== "success" || !["true", "false"].includes(run)) exit(1);`;
/** The gate's command: with change detection, skipped jobs pass if it said so; team pull requests may defer to their push. */
export const gateCommand = (detects: boolean, deferrable = false): string => ['node - <<\'JS\'', gateStart, ...(deferrable ? [gateDeferral] : []),
    gateSummary.replace('CHANGES\n', () => detects ? `${gateDetection.slice(1)}\n` : '\n').trimEnd(), ...(detects ? [gateValidity] : []),
    gateVerdict.replace('EXPECTED', () => detects ? '(run === "true" ? "success" : "skipped")' : '"success"'), 'JS'].join('\n');
export function dispatcher(raw: unknown): Job | undefined {
    if (raw === undefined)
        return;
    const c = object(raw, 'changes');
    keys(c, ['ignore'], 'changes');
    const ignore = strings(c['ignore'], 'ignore patterns').map(p => {
        const plain = p.endsWith('/**') ? p.slice(0, -3) : p;
        if (!/^[A-Za-z0-9_.-][A-Za-z0-9_./-]*$/.test(plain) || plain === '.' || plain.split('/').includes('..') || plain.startsWith('.github/') || plain === '.github' || /^gha\.config\.(json|ya?ml)$/.test(plain))
            throw new Error(`Invalid ignore pattern: ${p}`);
        return p;
    });
    const classify = `const fs = require("node:fs");
const selectValidation = ${selectValidation.toString()};
let run = true;
try {
  const compared = JSON.parse(fs.readFileSync(process.env.COMPARE, "utf8"));
  // Other states mean a rewritten history, whose files do not tell what changed.
  if (["ahead", "identical"].includes(compared.status)) run = selectValidation(compared.files, JSON.parse(process.env.IGNORE));
} catch {}
console.log(run);`;
    const script = `# Sets the output run to false when a push touches nothing but the paths of IGNORE. Whenever in doubt, it is true.
run=true
if [[ "$GITHUB_EVENT_NAME" == push && "$BEFORE" =~ ^[0-9a-f]{40}$ && "$BEFORE" != 0000000000000000000000000000000000000000 ]]; then
  file="$RUNNER_TEMP/gha-gen-compare.json"
  if gh api "repos/$GITHUB_REPOSITORY/compare/$BEFORE...$GITHUB_SHA" > "$file"; then
    run=$(COMPARE="$file" node - <<'JS'
${classify}
JS
) || run=true
  fi
fi
printf 'run=%s\\n' "$run" >> "$GITHUB_OUTPUT"`;
    return { name: 'Changes', 'runs-on': 'ubuntu-latest', permissions: { contents: 'read' }, outputs: { run: expression('steps.changes.outputs.run') }, steps: [{ name: 'Detect changes', id: 'changes', shell: 'bash', env: { GH_TOKEN: expression('github.token'), BEFORE: expression('github.event.before'), IGNORE: JSON.stringify(ignore) }, run: script }] };
}
export function requireValidation(job: Job): Job {
    const condition = job.if?.startsWith('${{ ') ? job.if.slice(4, -3).trim() : job.if;
    return { ...job, needs: [...new Set(['changes', ...(job.needs ?? [])])], if: expression(`needs.changes.outputs.run == 'true'${condition ? ` && (${condition})` : ''}`) };
}
/** True in a run started by a pull request from a branch of the repository itself (not a fork). */
export const teamPullRequest = "github.event_name == 'pull_request' && github.event.pull_request.head.repo.full_name == github.repository";
