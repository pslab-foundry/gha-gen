import type { ExecutionPlan, LogicalTask, PlannedJob, Operation } from '../../api/task.js';
import type { Job, Step } from '../../api/workflow.js';
import { expression } from '../../api/workflow.js';
export const shQuote = (s: string): string => "'" + s.replaceAll("'", "'\"'\"'") + "'";
export const checkout = (action: (id: string) => string): Step => ({ name: 'Checkout exact workflow revision', id: 'checkout', uses: action('checkout'), with: { 'persist-credentials': false } });
/** A short human-readable label: the first command line, or the action. */
function describe(step: Step): string {
    if (step.run === undefined)
        return step.uses ?? 'step';
    const lines = step.run.trim().split('\n');
    const first = lines[0]!.length > 72 ? lines[0]!.slice(0, 72).trimEnd() : lines[0]!;
    return first !== step.run.trim() ? `${first} …` : first;
}
function asSteps(op: Operation): readonly Step[] {
    if (op.kind === 'steps')
        return op.steps;
    return [{ ...(op.name ? { name: op.name } : {}), run: op.command, shell: 'bash', ...(op.cwd ? { 'working-directory': op.cwd } : {}), ...(op.env ? { env: op.env } : {}) }];
}
/** Path of the shared per-task report script, written next to the workflow. */
export const reportScriptPath = '.github/scripts/report-task.sh';
/**
 * Records one task: summary line, JUnit files written since the previous task's record (grouped jobs share a
 * workspace), and a JSON record. Inputs: TASK, JOB, TASK_RESULT, optional PREVIOUS, JUNIT (`find -path`
 * patterns, one per line) and EXPECTED_FAILURE. Fails when the task failed and was not expected to.
 * shortcut: mtime attribution; a suite that leaves results up to date (e.g. Gradle cache hits) reports no tests.
 */
export const reportScript = `reports="$RUNNER_TEMP/gha-gen-reports"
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
printf '%s | %s\\n' "$TASK" "$shown" >> "$GITHUB_STEP_SUMMARY"
if [ -n "\${JUNIT:-}" ]; then
  paths=()
  while IFS= read -r p; do [ -n "$p" ] && paths+=(-o -path "$p"); done <<< "$JUNIT"
  newer=()
  [ -z "\${PREVIOUS:-}" ] || newer=(-newer "$reports/$PREVIOUS.json")
  (cd "$GITHUB_WORKSPACE" && n=0 && find . -type f \\( "\${paths[@]:1}" \\) \${newer[@]+"\${newer[@]}"} -print0 | while IFS= read -r -d '' f; do
    n=$((n+1)); mkdir -p "$reports/$TASK.junit"; cp "$f" "$reports/$TASK.junit/$n-\${f##*/}"
  done) || true
fi
mkdir -p "$reports"
printf '{"task":"%s","job":"%s","result":"%s"}\\n' "$TASK" "$JOB" "$result" > "$reports/$TASK.json"
[ "$result" != failure ] || exit 1
`;
/** Static inputs of the report script for one task (ids are validated identifiers). */
function reportEnv(task: LogicalTask, job: string, previous: LogicalTask | undefined): Record<string, string> {
    return { TASK: task.id, JOB: job, ...(previous ? { PREVIOUS: previous.id } : {}), ...(task.junit?.length ? { JUNIT: task.junit.join('\n') } : {}), ...(task.expectedFailure ? { EXPECTED_FAILURE: 'true' } : {}) };
}
function ordinarySteps(job: PlannedJob, failFast: boolean): Step[] {
    const result: Step[] = [];
    const first = job.tasks[0]!;
    const sharedSetup = first.setup ?? [];
    result.push(...sharedSetup.map((s, i) => ({ ...s, id: `setup_${i}` })));
    const setupOk = ['steps.checkout.outcome == \'success\'', ...sharedSetup.map((_, i) => `steps.setup_${i}.outcome == 'success'`)];
    for (const [index, task] of job.tasks.entries()) {
        const previous: string[] = [];
        let n = 0;
        for (const step of task.operations.flatMap(asSteps)) {
            const sid = `task_${index}_${n++}`;
            const testCondition = ['!cancelled()', ...setupOk, ...(step.if === '!cancelled()' ? [] : previous), ...(step.if && step.if !== '!cancelled()' ? [`(${step.if})`] : [])];
            // Explicit status function avoids implicit success() suppressing independent suites.
            if (failFast && step.if !== '!cancelled()')
                testCondition.push('success()');
            // Grouped jobs prefix steps with their suite; a single-suite job is named after its suite.
            result.push({ ...step, id: sid, name: job.tasks.length > 1 ? `${(task.label ?? task.id).replace(` on ${task.runner}`, '')}: ${step.name ?? describe(step)}` : step.name ?? describe(step), if: expression(testCondition.join(' && ')), ...(task.expectedFailure ? { 'continue-on-error': true } : {}) });
            if (step.if !== '!cancelled()')
                previous.push(`steps.${sid}.outcome == 'success'`);
        }
        // Static task IDs only; outcome expression evaluated as env, not shell interpolation.
        result.push({ name: `Report ${task.id}`, if: '!cancelled()', shell: 'bash', env: { ...reportEnv(task, job.id, job.tasks[index - 1]), TASK_RESULT: expression(`${[...setupOk, ...previous].join(' && ')} && 'success' || 'failed-or-skipped'`) }, run: `bash ${reportScriptPath}` });
    }
    return result;
}
/** Path of the shared Gradle suite script, which runs one task's commands with retries and reports it. */
export const gradleScriptPath = '.github/scripts/gradle-task.sh';
/** Runs `$1` with bash up to ATTEMPTS times, then reports the task (see the report script for its inputs). */
export const gradleScript = `attempts="\${ATTEMPTS:-1}"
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
        if (commands.some(op => op.kind === 'command' && op.env && Object.keys(op.env).length))
            throw new Error('DanySK grouped commands must use explicit command arguments, not per-command env');
        if (!commands.length)
            throw new Error(`Gradle task ${task.id} requires a command`);
        const script = commands.map(op => op.kind === 'command' ? op.command : '').join(' && ');
        // Known-to-fail suites run once.
        const env = { ...reportEnv(task, job.id, job.tasks[index - 1]), ATTEMPTS: String(task.expectedFailure ? 1 : attempts) };
        runs.push(`${Object.entries(env).map(([k, v]) => `${k}=${shQuote(v)}`).join(' ')} bash "$GITHUB_WORKSPACE/${gradleScriptPath}" ${shQuote(script)}`);
        post.push(...task.operations.filter(op => op.kind === 'steps').flatMap(asSteps));
    }
    const check = runs.length === 1 ? runs[0]! : failFast ? runs.join(' && ') : `status=0; ${runs.map(r => `${r} || status=1`).join('; ')}; exit "$status"`;
    return [{ name: 'Run Gradle task group', id: 'gradle', uses: action('gradle'), with: { ...options, 'build-command': 'true', 'check-command': check, 'retries-on-failure': 1, 'should-deploy': false, 'should-run-codecov': false } }, ...post];
}
export const reportArtifactPrefix = 'gha-gen-reports-';
const reportUpload = (job: string, action: (id: string) => string): Step => ({ name: 'Upload task reports', if: '!cancelled()', uses: action('upload'), with: { name: reportArtifactPrefix + job, path: `${expression('runner.temp')}/gha-gen-reports`, 'if-no-files-found': 'ignore', 'retention-days': 7 } });
/** A single suite's name; a group lists its suites (or counts them, if too long) with the shared component and runner. */
function jobName(tasks: readonly LogicalTask[]): string {
    const first = tasks[0]!;
    if (tasks.length === 1)
        return first.name;
    const component = (t: LogicalTask) => t.name.split(': ')[0]!;
    const shared = tasks.every(t => component(t) === component(first)) ? component(first) : undefined;
    const label = (t: LogicalTask) => (shared ? t.label ?? t.id : t.name).replace(` on ${first.runner}`, '');
    const listed = `${shared ? shared + ': ' : ''}${tasks.map(label).join(', ')} on ${first.runner}`;
    return listed.length <= 100 ? listed : `${shared ? shared + ': ' : ''}${tasks.length} suites on ${first.runner}`;
}
export function lowerPlan(plan: ExecutionPlan, action: (id: string) => string, failFast: boolean): Record<string, Job> {
    const jobs: Record<string, Job> = Object.create(null) as Record<string, Job>;
    for (const j of plan.jobs) {
        const t: LogicalTask = j.tasks[0]!;
        jobs[j.id] = { name: jobName(j.tasks), 'runs-on': t.runner, permissions: t.permissions, ...(j.needs.length ? { needs: j.needs } : {}), ...(t.condition ? { if: t.condition } : {}), steps: [checkout(action), ...(t.backend === 'gradle-danysk' ? gradleSteps(j, action, failFast) : ordinarySteps(j, failFast)), reportUpload(j.id, action)] };
    }
    return jobs;
}
