/** What a graph can show: conceptual stages, the workflow files they map to, jobs, their steps, and the actions steps run. */
export const levels = ['stages', 'workflows', 'jobs', 'steps', 'actions'] as const;
export type Level = typeof levels[number];
/** `logical`: stages and the workflows they land in; `physical`: the jobs of the compiled workflows, by stage. */
export const presets: Readonly<Record<string, readonly Level[]>> = { logical: ['stages', 'workflows'], physical: ['workflows', 'stages', 'jobs'] };
