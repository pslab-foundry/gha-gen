import type { Permissions, Step } from './workflow.js';
/** Commands are trusted repository configuration, never interpolated from event payloads. */
export type Operation = {
    readonly kind: 'command';
    readonly command: string;
    /** Step name; defaults to the first command line. */
    readonly name?: string;
    readonly env?: Readonly<Record<string, string>>;
    readonly cwd?: string;
} | {
    readonly kind: 'steps';
    readonly steps: readonly Step[];
};
export type Trust = 'validation' | 'release';
export interface LogicalTask {
    readonly id: string;
    /** Human-readable `<component>: <label>`. */
    readonly name: string;
    /** Short description without the component (e.g. `Python 3.12 tests on ubuntu-latest`); defaults to the id. */
    readonly label?: string;
    readonly runner: string;
    readonly family: string;
    readonly backend: string;
    readonly backendOptions?: Readonly<Record<string, string | number | boolean>>;
    /** Equal keys promise that shared setup and execution state are compatible. */
    readonly setupKey: string;
    readonly trust: Trust;
    readonly permissions: Permissions;
    readonly needs: readonly string[];
    readonly operations: readonly Operation[];
    readonly isolated?: boolean;
    readonly origin?: string;
    readonly setup?: readonly Step[];
    readonly condition?: string;
    /** `find -path` patterns, relative to the workspace and starting with `./`, of JUnit XML files the task writes. */
    readonly junit?: readonly string[];
    /** Runtime values that distinguish this task from its siblings (e.g. `{ python: '3.12' }`); job matrices vary them. */
    readonly variant?: Readonly<Record<string, string>>;
    /** Known to fail: run without blocking; a pass is reported as `unexpected-pass` with a warning. */
    readonly expectedFailure?: boolean;
}
export type Strategy = 'parallel' | 'by-runtime' | 'compact' | 'matrix';
export interface PlannedJob {
    readonly id: string;
    readonly tasks: readonly LogicalTask[];
    readonly needs: readonly string[];
}
export interface ExecutionPlan {
    readonly strategy: Strategy;
    readonly jobs: readonly PlannedJob[];
}
