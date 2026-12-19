import type { HistoricJob } from '../../api/history.js';
import type { Compilation } from './compile.js';
/** Fewer successful samples than this give no estimate. */
const minimumRuns = 3;
/**
 * Suggest `timeout-minutes` per job: half again the slowest successful duration, but at least five minutes more,
 * within 5..360. History is matched to jobs by display name, so jobs renamed since those runs get no estimate.
 */
export function estimateTimeouts(compilation: Compilation, runs: readonly (readonly HistoricJob[])[]): Record<string, number> {
    const result: Record<string, number> = {};
    for (const [id, job] of Object.entries(compilation.workflow.jobs)) {
        const durations = runs.flatMap(run => run.filter(j => j.name === job.name && j.conclusion === 'success' && j.completed_at)
            .map(j => (Date.parse(j.completed_at!) - Date.parse(j.started_at)) / 60000)).filter(d => Number.isFinite(d) && d >= 0);
        if (durations.length < minimumRuns)
            continue;
        const slowest = Math.max(...durations);
        result[id] = Math.min(360, Math.max(5, Math.ceil(Math.max(slowest * 1.5, slowest + 5))));
    }
    return result;
}
