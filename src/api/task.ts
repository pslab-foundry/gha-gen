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
/** Conceptual CI stage, in pipeline order. */
export type Stage = 'build' | 'check' | 'test' | 'docs' | 'release' | 'publish';
export const stages: readonly Stage[] = ['build', 'check', 'test', 'docs', 'release', 'publish'];
/** What a task specializes beyond its platform: a runtime (`Python 3.12`, `Java 21 (Zulu)`) or a document. */
export interface Variant {
    /** Display family, e.g. `Python`, `Java`, `JS on Node`, `Native`, or a document id. */
    readonly family: string;
    readonly version?: string;
    /** Distinguishes variants of one family and version (e.g. a JVM vendor); named only when a workflow uses several. */
    readonly qualifier?: string;
    /** Short family slug for ids, e.g. `py`, `java`. */
    readonly kind: string;
    /** Id fragment, e.g. `py3.12`, `java21-zulu`. */
    readonly slug: string;
    /** Values job matrices may vary, e.g. `{ python: '3.12' }`. */
    readonly matrix?: Readonly<Record<string, string>>;
}
export interface LogicalTask {
    readonly id: string;
    /** Stage the task belongs to; defaults to `test`. Jobs never mix stages. */
    readonly stage?: Stage;
    /** Component id, in repositories with several components. */
    readonly component?: string;
    /** Set when the task is one of per-platform replicas: its runner is part of its identity. */
    readonly platform?: boolean;
    readonly variant?: Variant;
    /** A deviation from the task's siblings, shown in parentheses (e.g. `coverage`). */
    readonly note?: string;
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
