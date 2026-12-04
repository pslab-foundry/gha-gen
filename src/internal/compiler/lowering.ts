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
    return [{ run: op.command, shell: 'bash', ...(op.cwd ? { 'working-directory': op.cwd } : {}), ...(op.env ? { env: op.env } : {}) }];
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
            result.push({ ...step, id: sid, name: `${task.id}: ${step.name ?? describe(step)}`, if: expression(testCondition.join(' && ')) });
            if (step.if !== '!cancelled()')
                previous.push(`steps.${sid}.outcome == 'success'`);
        }
        // Static task IDs only; outcome expression evaluated as env, not shell interpolation.
        result.push({ name: `Report ${task.id}`, if: '!cancelled()', shell: 'bash', env: { TASK_RESULT: expression(`${[...setupOk, ...previous].join(' && ')} && 'success' || 'failed-or-skipped'`) }, run: `printf '%s | %s\\n' ${shQuote(task.id)} "$TASK_RESULT" >> "$GITHUB_STEP_SUMMARY"\n[ "$TASK_RESULT" = success ] || exit 1` });
    }
    return result;
}
function gradleSteps(job: PlannedJob, action: (id: string) => string, failFast: boolean): Step[] {
    const first = job.tasks[0]!;
    const options = { ...first.backendOptions };
    const attempts = Number(options['retries-on-failure'] ?? 2);
    // One composite invocation per physical job. For grouped suites retry only individual commands.
    const lines = ['status=0'];
    const post: Step[] = [];
    for (const task of job.tasks) {
        const commands = task.operations.filter(op => op.kind === 'command');
        if (commands.some(op => op.kind === 'command' && op.env && Object.keys(op.env).length))
            throw new Error('DanySK grouped commands must use explicit command arguments, not per-command env');
        if (!commands.length)
            throw new Error(`Gradle task ${task.id} requires a command`);
        const script = commands.map(op => op.kind === 'command' ? op.command : '').join(' &&\n');
        lines.push('passed=0', `for attempt in $(seq 1 ${attempts}); do`, `  if bash -e -c ${shQuote(script)}; then passed=1; break; fi`, `  if [ "$attempt" -lt ${attempts} ]; then sleep 5; fi`, 'done', `if [ "$passed" -eq 1 ]; then printf '%s | success\\n' ${shQuote(task.id)} >> "$GITHUB_STEP_SUMMARY"; else printf '%s | failure\\n' ${shQuote(task.id)} >> "$GITHUB_STEP_SUMMARY"; status=1; fi`);
        if (failFast)
            lines.push('[ "$status" -eq 0 ] || exit "$status"');
        post.push(...task.operations.filter(op => op.kind === 'steps').flatMap(asSteps));
    }
    lines.push('exit "$status"');
    return [{ name: 'Run Gradle task group', id: 'gradle', uses: action('gradle'), with: { ...options, 'build-command': 'true', 'check-command': lines.join('\n'), 'retries-on-failure': 1, 'should-deploy': false, 'should-run-codecov': false } }, ...post];
}
export function lowerPlan(plan: ExecutionPlan, action: (id: string) => string, failFast: boolean): Record<string, Job> {
    const jobs: Record<string, Job> = Object.create(null) as Record<string, Job>;
    for (const j of plan.jobs) {
        const t: LogicalTask = j.tasks[0]!;
        jobs[j.id] = { name: j.tasks.length === 1 ? t.name : `${t.family} on ${t.runner} (${j.tasks.length} tasks)`, 'runs-on': t.runner, permissions: t.permissions, ...(j.needs.length ? { needs: j.needs } : {}), ...(t.condition ? { if: t.condition } : {}), steps: [checkout(action), ...(t.backend === 'gradle-danysk' ? gradleSteps(j, action, failFast) : ordinarySteps(j, failFast))] };
    }
    return jobs;
}
