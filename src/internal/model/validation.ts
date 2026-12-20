import type { Workflow } from '../../api/workflow.js';
import { isCallJob } from '../../api/workflow.js';
import { topologicalOrder } from './graph.js';
export const validId = (id: string): boolean => /^[A-Za-z_][A-Za-z0-9_-]*$/.test(id);
export function validateWorkflow(workflow: Workflow): void {
    const jobs = Object.entries(workflow.jobs);
    if (!jobs.length)
        throw new Error('Workflow must contain jobs');
    if (!Object.keys(workflow.on).length)
        throw new Error('Workflow must contain triggers');
    for (const [id, job] of jobs) {
        if (!validId(id))
            throw new Error(`Invalid job id: ${id}`);
        if (isCallJob(job)) {
            // Only reusable workflows of the repository itself, so their content is generated and reviewed alongside.
            if (!/^\.\/\.github\/workflows\/[A-Za-z0-9_.-]+\.ya?ml$/.test(job.uses))
                throw new Error(`Job ${id}: calls only local reusable workflows, not ${job.uses}`);
            continue;
        }
        if (!job['runs-on'] || !job.steps.length)
            throw new Error(`Job ${id} requires a runner and steps`);
        const seen = new Set<string>();
        for (const step of job.steps) {
            if ((typeof step.run === 'string') === (typeof step.uses === 'string'))
                throw new Error(`Job ${id}: step requires exactly one of run/uses`);
            if (step.run === '' || step.uses === '')
                throw new Error(`Job ${id}: empty operation`);
            if (step.with && !step.uses)
                throw new Error(`Job ${id}: with requires uses`);
            if (step.id) {
                if (!validId(step.id))
                    throw new Error(`Invalid step id: ${step.id}`);
                if (seen.has(step.id))
                    throw new Error(`Duplicate step id: ${step.id}`);
                seen.add(step.id);
            }
        }
    }
    topologicalOrder(jobs, ([id]) => id, ([, job]) => job.needs ?? []);
}
