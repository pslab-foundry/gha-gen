import type { CallJob, Job, Step, Workflow } from '../../api/workflow.js';
import { isCallJob } from '../../api/workflow.js';
import { pattern } from '../model/planner.js';
import { describe, scriptsDir, withoutEnvironment } from './lowering.js';
export interface ScriptSettings {
    readonly width: number;
    /** Patterns (`*` wildcard) of the names of steps whose commands always, or never, become scripts. */
    readonly always: readonly string[];
    readonly never: readonly string[];
}
const named = (globs: readonly string[], name: string): boolean => globs.some(g => pattern(g).test(name));
/** Rejects patterns that name no step of any workflow. */
export function checkScriptPatterns({ always, never }: ScriptSettings, workflows: readonly Workflow[]): void {
    const names = workflows.flatMap(w => Object.values(w.jobs)).flatMap(j => isCallJob(j) ? [] : j.steps.map(s => s.name ?? describe(s)));
    for (const [key, globs] of Object.entries({ always, never }))
        for (const glob of globs)
            if (!names.some(n => pattern(glob).test(n)))
                throw new Error(`scripts.${key}: pattern ${glob} matches no step`);
}
/** Kebab-case file stem from an id or name, cut at a word within 60 characters. */
function stem(text: string): string {
    const full = text.replace(/(?:La)?TeX/g, word => word.toLowerCase()).replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    return (full.length > 60 ? full.slice(0, 61).replace(/-[^-]*$/, '') : full) || 'script';
}
/** What a command runs, without environment assignments, flags or paths: `X=1 ./gradlew :a:bTest --continue` → `gradlew :a:bTest`. */
function commandLabel(run: string): string {
    const line = withoutEnvironment(run.trim()).split('\n')[0]!;
    const words: string[] = [];
    for (const word of line.split(/\s+/)) {
        if (word.startsWith('-') || /[|&;<>$]/.test(word))
            break;
        words.push(word.replace(/['"]/g, '').replace(/^.*\//, '').replace(/\.(?:sh|py|js|mjs)$/, ''));
    }
    return words.join(' ') || 'run';
}
/** A step's name, unless lowering made it up from the command: then what the command runs. */
function label(step: Step): string {
    if (step.name !== undefined && step.name !== describe(step))
        return step.name;
    return step.run ? commandLabel(step.run) : step.id ?? 'run';
}
/** The workflow, job and step parts of a script name, each left out when it adds no word to those before it. */
function scriptName(...parts: readonly (string | undefined)[]): string {
    const seen = new Set<string>(), kept: string[] = [];
    for (const part of parts) {
        const words = part === undefined ? [] : stem(part).split('-');
        if (words.some(w => !seen.has(w)))
            kept.push(...words);
        words.forEach(w => seen.add(w));
    }
    return kept.join('-');
}
/**
 * Move every multi-line bash script of the workflow into `.github/scripts/gha-gen/*.sh`, and every one-line command longer
 * than the width by more than a tenth, unless the settings say otherwise, one file per distinct script, and check out those files in jobs that would
 * otherwise not have them. Other shells keep inline scripts. Files are named after the workflow (`name`, unless it is
 * the CI workflow), the job and what the step runs.
 */
export function externalize(workflow: Workflow, scripts: Readonly<Record<string, string>>, checkoutAction: string, settings: ScriptSettings, name?: string): { workflow: Workflow; scripts: Record<string, string> } {
    const files: Record<string, string> = { ...scripts };
    const byContent = new Map(Object.entries(files).map(([p, text]) => [text, p]));
    const file = (text: string, name: string): string => {
        const known = byContent.get(text);
        if (known)
            return known;
        let path = `${scriptsDir}/${stem(name)}.sh`, n = 2;
        while (Object.hasOwn(files, path))
            path = `${scriptsDir}/${stem(name)}-${n++}.sh`;
        files[path] = text;
        byContent.set(text, path);
        return path;
    };
    const long = (text: string): boolean => text.trim().includes('\n') || text.trim().length > Math.floor(settings.width * 1.1);
    // Script files are not evaluated as expressions, so text with expressions (e.g. matrix values) stays inline.
    const moves = (text: unknown, step: Step): text is string => {
        const label = step.name ?? describe(step), always = named(settings.always, label), never = named(settings.never, label);
        if (always && never)
            throw new Error(`Step ${label} matches both scripts.always and scripts.never`);
        return typeof text === 'string' && !never && (always || long(text)) && !text.includes('${{');
    };
    const jobs: Record<string, Job | CallJob> = {};
    for (const [id, job] of Object.entries(workflow.jobs)) {
        if (isCallJob(job)) {
            jobs[id] = job;
            continue;
        }
        const steps = job.steps.map((step): Step => {
            if (step.shell === 'bash' && moves(step.run, step)) {
                const path = file(step.run.trimEnd() + '\n', scriptName(name, id, label(step)));
                // Relative paths would resolve against the step's working directory.
                // GitHub would show the script's path as the name.
                return { name: describe(step), ...step, run: step['working-directory'] ? `bash "$GITHUB_WORKSPACE/${path}"` : `bash ${path}` };
            }
            const command = step.with?.['check-command'];
            if (moves(command, step))
                return { ...step, with: { ...step.with, 'check-command': `bash "$GITHUB_WORKSPACE/${file(command.trimEnd() + '\n', scriptName(name, id, 'check'))}"` } };
            return step;
        });
        const usesScripts = JSON.stringify(steps).includes(`${scriptsDir}/`);
        const checksOut = steps.some(s => s.uses === checkoutAction);
        // Checking out needs read access to contents, even for jobs that otherwise need no permissions.
        jobs[id] = usesScripts && !checksOut ? { ...job, permissions: { ...job.permissions, contents: job.permissions?.['contents'] === 'write' ? 'write' : 'read' }, steps: [{ name: 'Check out generated scripts', uses: checkoutAction, with: { 'persist-credentials': false, 'sparse-checkout': scriptsDir, 'sparse-checkout-cone-mode': false } }, ...steps] } : { ...job, steps };
    }
    // Scripts may call other scripts (e.g. Gradle groups call the report script).
    const used = JSON.stringify(jobs) + Object.values(files).join('\n');
    return { workflow: { ...workflow, jobs }, scripts: Object.fromEntries(Object.entries(files).filter(([p]) => used.includes(p)).sort(([a], [b]) => a < b ? -1 : 1)) };
}
