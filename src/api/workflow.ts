/** JSON-compatible representation of the supported GitHub Actions workflow subset. */
export type Scalar = string | number | boolean | null;
export type YamlValue = Scalar | readonly YamlValue[] | {
    readonly [key: string]: YamlValue;
};
export type Permissions = Readonly<Record<string, 'read' | 'write' | 'none'>>;
export interface Step {
    readonly name?: string;
    readonly id?: string;
    readonly if?: string;
    readonly run?: string;
    readonly uses?: string;
    readonly with?: Readonly<Record<string, string | number | boolean>>;
    readonly env?: Readonly<Record<string, string>>;
    readonly shell?: string;
    readonly 'working-directory'?: string;
    readonly 'continue-on-error'?: boolean;
}
export interface Job {
    readonly name?: string;
    readonly 'runs-on': string;
    readonly needs?: readonly string[];
    readonly if?: string;
    readonly permissions?: Permissions;
    readonly steps: readonly Step[];
    readonly outputs?: Readonly<Record<string, string>>;
    readonly environment?: string | { readonly name: string; readonly url: string };
    readonly concurrency?: {
        readonly group: string;
        readonly 'cancel-in-progress': boolean;
    };
    readonly 'timeout-minutes'?: number;
    readonly strategy?: {
        readonly 'fail-fast': boolean;
        readonly matrix: { readonly include: readonly Readonly<Record<string, string>>[] };
    };
}
/** A job that runs a reusable workflow of the repository (`uses: ./.github/workflows/<file>`). */
export interface CallJob {
    readonly name?: string;
    readonly needs?: readonly string[];
    readonly if?: string;
    readonly permissions?: Permissions;
    readonly uses: string;
    readonly with?: Readonly<Record<string, string>>;
    readonly secrets?: Readonly<Record<string, string>>;
}
export const isCallJob = (job: Job | CallJob): job is CallJob => 'uses' in job;
export interface Workflow {
    readonly name: string;
    readonly on: Readonly<Record<string, YamlValue>>;
    readonly permissions: Permissions;
    readonly jobs: Readonly<Record<string, Job | CallJob>>;
    readonly concurrency?: {
        readonly group: string;
        /** A boolean or a `${{ }}` expression. */
        readonly 'cancel-in-progress': boolean | string;
    };
}
export function expression(source: string): string {
    if (!source.trim() || /\}\}|\$\{\{|[\r\n]/.test(source))
        throw new Error('Invalid GitHub expression');
    return '${{ ' + source + ' }}';
}
