import type { ExecutionPlan, LogicalTask, PlannedJob, Operation } from '../../api/task.js';
import type { Job, Step } from '../../api/workflow.js';
import { expression } from '../../api/workflow.js';
import { jobName, namingFor, taskPrefix } from './naming.js';
import type { Naming } from './naming.js';
export const shQuote = (s: string): string => "'" + s.replaceAll("'", "'\"'\"'") + "'";
export const checkout = (action: (id: string) => string): Step => ({ name: 'Check out', id: 'checkout', uses: action('checkout'), with: { 'persist-credentials': false } });
/** A command without its leading environment assignments (`X=1 make` → `make`). */
export const withoutEnvironment = (command: string): string => command.replace(/^(?:\w+=(?:'[^']*'|"[^"]*"|\S*)\s+)*/, '');
/** A short human-readable label: the first command line, or the action. */
export function describe(step: Step): string {
    if (step.run === undefined)
        return step.uses ?? 'step';
    const run = withoutEnvironment(step.run.trim()), line = run.split('\n')[0]!;
    const first = line.length > 72 ? line.slice(0, 72).trimEnd() : line;
    return first !== run ? `${first} …` : first;
}
function asSteps(op: Operation): readonly Step[] {
    if (op.kind === 'steps')
        return op.steps;
    return [{ ...(op.name ? { name: op.name } : {}), run: op.command, shell: 'bash', ...(op.cwd ? { 'working-directory': op.cwd } : {}), ...(op.env ? { env: op.env } : {}) }];
}
/** Folder of the generated scripts, apart from the repository's own in `.github/scripts`. */
export const scriptsDir = '.github/scripts/gha-gen';
/** Path of the shared per-task report script. */
export const reportScriptPath = `${scriptsDir}/report-task.sh`;
/**
 * Records one task: a log line, JUnit files written since the previous task's record (grouped jobs share a
 * workspace), and a JSON record. Inputs: TASK, TASK_RESULT, optional PREVIOUS, JUNIT (`find -path`
 * patterns, one per line) and EXPECTED_FAILURE. Fails when the task failed and was not expected to.
 * shortcut: mtime attribution; a suite that leaves results up to date (e.g. Gradle cache hits) reports no tests.
 */
export const reportScript = `# Records the result of a task for the gate's summary, and fails if the task failed. Reads:
#   TASK              the id of the task
#   TASK_RESULT       success, or anything else for a failure
#   EXPECTED_FAILURE  true if the task is known to fail: then a failure passes, and a success is pointed out
#   JUNIT             where the task writes JUnit files: patterns for find -path, one per line
#   PREVIOUS          the task before it that writes to the same places: only files newer than its record count
# Writes TASK.json and TASK.junit/ to a folder that the job uploads.
reports="$RUNNER_TEMP/gha-gen-reports"
if [ "$TASK_RESULT" = success ]; then result=success; else result=failure; fi
shown="$TASK_RESULT"
if [ "\${EXPECTED_FAILURE:-}" = true ]; then
  if [ "$result" = success ]; then
    result=unexpected-pass
    echo "::warning title=Unexpected pass::Task $TASK passed; remove it from execution.expectedFailures"
  else
    result=expected-failure
  fi
  shown="$result"
fi
echo "$TASK: $shown"
if [ -n "\${JUNIT:-}" ]; then
  paths=()
  while IFS= read -r p; do [ -n "$p" ] && paths+=(-o -path "$p"); done <<< "$JUNIT"
  newer=()
  # Suites that share a workspace leave their files side by side.
  [ -z "\${PREVIOUS:-}" ] || [ ! -f "$reports/$PREVIOUS.json" ] || newer=(-newer "$reports/$PREVIOUS.json")
  (cd "$GITHUB_WORKSPACE" && n=0 && find . -type f \\( "\${paths[@]:1}" \\) \${newer[@]+"\${newer[@]}"} -print0 | while IFS= read -r -d '' f; do
    n=$((n+1)); mkdir -p "$reports/$TASK.junit"; cp "$f" "$reports/$TASK.junit/$n-\${f##*/}"
  done) || true
fi
mkdir -p "$reports"
printf '{"task":"%s","result":"%s"}\\n' "$TASK" "$result" > "$reports/$TASK.json"
[ "$result" != failure ] || exit 1
`;
/** Static inputs of the report script for one task (ids are validated identifiers). */
function reportEnv(task: LogicalTask, previous: LogicalTask | undefined): Record<string, string> {
    // Suites that write to the same places tell their files apart by when they were written.
    const shared = previous?.junit?.some(p => task.junit?.includes(p));
    return { TASK: task.id, ...(shared ? { PREVIOUS: previous!.id } : {}), ...(task.junit?.length ? { JUNIT: task.junit.join('\n') } : {}), ...(task.expectedFailure ? { EXPECTED_FAILURE: 'true' } : {}) };
}
function ordinarySteps(job: PlannedJob, failFast: boolean, naming: Naming): Step[] {
    const result: Step[] = [];
    const first = job.tasks[0]!;
    const sharedSetup = first.setup ?? [];
    result.push(...sharedSetup.map((s, i) => ({ ...s, id: `setup_${i}` })));
    const setupOk = ['steps.checkout.outcome == \'success\'', ...sharedSetup.map((_, i) => `steps.setup_${i}.outcome == 'success'`)];
    for (const [index, task] of job.tasks.entries()) {
        // Grouped jobs prefix steps with what tells their task apart (`3.12 › Test`); single-task jobs need no prefix.
        const named = (name: string) => job.tasks.length > 1 ? `${taskPrefix(task, job.tasks, naming)} › ${name}` : name;
        const previous: string[] = [];
        let n = 0;
        for (const step of task.operations.flatMap(asSteps)) {
            const sid = `task_${index}_${n++}`;
            const testCondition = ['!cancelled()', ...setupOk, ...(step.if === '!cancelled()' ? [] : previous), ...(step.if && step.if !== '!cancelled()' ? [`(${step.if})`] : [])];
            // Explicit status function avoids implicit success() suppressing independent suites.
            if (failFast && step.if !== '!cancelled()')
                testCondition.push('success()');
            result.push({ ...step, id: sid, name: named(step.name ?? describe(step)), if: expression(testCondition.join(' && ')), ...(task.expectedFailure ? { 'continue-on-error': true } : {}) });
            if (step.if !== '!cancelled()')
                previous.push(`steps.${sid}.outcome == 'success'`);
        }
        // Static task IDs only; outcome expression evaluated as env, not shell interpolation.
        result.push({ name: named('Report'), if: '!cancelled()', shell: 'bash', env: { ...reportEnv(task, job.tasks[index - 1]), TASK_RESULT: expression(`${[...setupOk, ...previous].join(' && ')} && 'success' || 'failed-or-skipped'`) }, run: `bash ${reportScriptPath}` });
    }
    return result;
}
/** Path of the shared Gradle suite script, which runs one task's commands with retries and reports it. */
export const gradleScriptPath = `${scriptsDir}/gradle-task.sh`;
/** Runs `$1` with bash up to ATTEMPTS times, then reports the task (see the report script for its inputs). */
export const gradleScript = `# Runs the command of a Gradle task, $1, until it succeeds, then reports it. Reads:
#   ATTEMPTS  how many times to try (1)
#   TASK, PREVIOUS, JUNIT, EXPECTED_FAILURE: see report-task.sh
attempts="\${ATTEMPTS:-1}"
TASK_RESULT=failure
for attempt in $(seq 1 "$attempts"); do
  if bash -e -c "$1"; then TASK_RESULT=success; break; fi
  if [ "$attempt" -lt "$attempts" ]; then sleep 5; fi
done
export TASK_RESULT
bash "$GITHUB_WORKSPACE/${reportScriptPath}"
`;
function gradleSteps(job: PlannedJob, action: (id: string) => string, failFast: boolean): Step[] {
    const first = job.tasks[0]!;
    const options = { ...first.backendOptions };
    const attempts = Number(options['retries-on-failure'] ?? 2);
    // One composite invocation per physical job. For grouped suites retry only individual commands.
    const runs: string[] = [];
    const post: Step[] = [];
    for (const [index, task] of job.tasks.entries()) {
        const commands = task.operations.filter(op => op.kind === 'command');
        if (commands.some(op => op.env && Object.keys(op.env).length))
            throw new Error('DanySK grouped commands must use explicit command arguments, not per-command env');
        if (!commands.length)
            throw new Error(`Gradle task ${task.id} requires a command`);
        const script = commands.map(op => op.command).join(' && ');
        // Known-to-fail suites run once.
        const env = { ...reportEnv(task, job.tasks[index - 1]), ATTEMPTS: String(task.expectedFailure ? 1 : attempts) };
        runs.push(`${Object.entries(env).map(([k, v]) => `${k}=${shQuote(v)}`).join(' ')} \\\n  bash "$GITHUB_WORKSPACE/${gradleScriptPath}" ${shQuote(script)}`);
        post.push(...task.operations.filter(op => op.kind === 'steps').flatMap(asSteps));
    }
    // A lone command stays on its line: matrix values keep it out of a script.
    const check = runs.length === 1
        ? runs[0]!.replace(' \\\n ', '')
        : failFast
            ? `# A failed task stops those after it.\n${runs.map(r => `${r} || exit 1`).join('\n')}`
            : `# Every task runs, whatever becomes of those before it.\nstatus=0\n${runs.map(r => `${r} || status=1`).join('\n')}\nexit "$status"`;
    return [...(first.setup ?? []), { name: 'Run Gradle task group', id: 'gradle', uses: action('gradle'), with: { ...options, 'build-command': 'true', 'check-command': check, 'retries-on-failure': 1, 'should-deploy': false, 'should-run-codecov': false } }, ...post];
}
export const reportArtifactPrefix = 'gha-gen-reports-';
// Named after the job's first task, which tells matrix cells apart; `nameReports` renames those of other jobs.
const reportUpload = (job: PlannedJob, action: (id: string) => string, days: number): Step => ({ name: 'Upload reports', if: '!cancelled()', uses: action('upload'), with: { name: reportArtifactPrefix + job.tasks[0]!.id, path: `${expression('runner.temp')}/gha-gen-reports`, 'if-no-files-found': 'ignore', 'retention-days': days } });
/** Report artifacts named after their job, except in matrix jobs, where each cell uploads its own. */
export const nameReports = (jobs: Readonly<Record<string, Job>>): Record<string, Job> => Object.fromEntries(Object.entries(jobs).map(([id, job]) =>
    [id, job.strategy ? job : { ...job, steps: job.steps.map(s => String(s.with?.['name']).startsWith(reportArtifactPrefix) ? { ...s, with: { ...s.with, name: reportArtifactPrefix + id } } : s) }]));
/** Restores the npm cache once per job: its key does not depend on the Node version. */
function cacheOnce(steps: readonly Step[]): Step[] {
    const seen = new Set<string>();
    return steps.map(s => {
        if (!s.uses?.startsWith('actions/setup-node@') || s.with?.['cache'] === undefined)
            return s;
        const { cache, 'cache-dependency-path': lockfile, ...inputs } = s.with;
        const key = JSON.stringify([cache, lockfile]);
        if (seen.has(key))
            return { ...s, with: { ...inputs, 'package-manager-cache': false } };
        seen.add(key);
        return s;
    });
}
export function lowerPlan(plan: ExecutionPlan, action: (id: string) => string, failFast: boolean, reportDays: number): Record<string, Job> {
    const jobs: Record<string, Job> = Object.create(null) as Record<string, Job>;
    const naming = namingFor(plan.jobs.flatMap(j => j.tasks));
    for (const j of plan.jobs) {
        const t: LogicalTask = j.tasks[0]!;
        jobs[j.id] = { name: jobName(j.tasks, naming), 'runs-on': t.runner, permissions: t.permissions, ...(j.needs.length ? { needs: j.needs } : {}), ...(t.condition ? { if: t.condition } : {}), steps: [checkout(action), ...(t.backend === 'gradle-danysk' ? gradleSteps(j, action, failFast) : cacheOnce(ordinarySteps(j, failFast, naming))), reportUpload(j, action, reportDays)] };
    }
    return jobs;
}
