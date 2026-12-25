import type { LogicalTask, Strategy } from './task.js';
import type { Step } from './workflow.js';
export interface ArtifactConfig {
    readonly name: string;
    readonly paths: readonly string[];
    readonly always?: boolean;
    readonly retentionDays?: number;
}
export interface ComponentConfig {
    readonly profile: string;
    readonly path?: string;
    readonly options?: Readonly<Record<string, unknown>>;
    /** Components whose Build this one waits for. */
    readonly needs?: readonly string[];
}
export interface ReleaseConfig {
    readonly provider: 'semantic-release' | 'timestamp';
    readonly toolchain?: 'node' | 'uv' | 'gradle';
    readonly nodeVersion?: string;
    readonly javaVersion?: string;
    readonly javaVendor?: string;
    readonly gradleInputs?: Readonly<Record<string, string>>;
    readonly runner?: string;
    readonly branches?: readonly string[];
    readonly manual?: boolean;
    readonly artifact?: string | readonly string[];
    readonly secrets?: Readonly<Record<string, string>>;
    readonly command?: string;
    readonly setup?: readonly Step[];
    readonly permissions?: Readonly<Record<string, 'read' | 'write' | 'none'>>;
    /** Generate `.releaserc.yaml` and the publication workflows. */
    readonly managed?: true;
    /** Validated artifacts attached to the GitHub release. */
    readonly assets?: readonly string[];
    /** Commit `CHANGELOG.md` with each release (default true). */
    readonly changelog?: boolean;
    /** Preview the next release on pushes to other branches (semantic-release `--dry-run`). */
    readonly dryRun?: boolean;
    /** Publication destinations by id: `type` (npm, pypi, gradle, docker, command) and its settings. */
    readonly publish?: Readonly<Record<string, Readonly<Record<string, unknown>> & { readonly type: string }>>;
}
export interface DocsConfig {
    readonly command: string;
    readonly path: string;
    readonly runner?: string;
    readonly cwd?: string;
    readonly setup?: readonly Step[];
    readonly pages?: boolean;
}
export interface Configuration {
    readonly schemaVersion: 1;
    readonly name?: string;
    readonly profile?: string;
    readonly options?: Readonly<Record<string, unknown>>;
    readonly components?: Readonly<Record<string, ComponentConfig>>;
    readonly execution?: {
        readonly strategy?: Strategy;
        /** Run build tasks before the tests (default true). */
        readonly buildFirst?: boolean;
        readonly failFast?: boolean;
        /** Cancel runs superseded by a newer commit (default true). */
        readonly cancelSuperseded?: boolean;
        readonly timeoutMinutes?: number;
        /** Named groups of task id patterns that share a job. */
        readonly groups?: Readonly<Record<string, readonly string[]>>;
        /** Task id patterns (`*` wildcard) of known-to-fail combinations. */
        readonly expectedFailures?: readonly string[];
        /** Job id patterns (`*` wildcard) to `timeout-minutes`, overriding `timeoutMinutes`. */
        readonly timeouts?: Readonly<Record<string, number>>;
    };
    readonly branches?: {
        readonly stable?: readonly string[];
        /** Branch globs whose pushes trigger validation. */
        readonly push?: readonly string[];
    };
    /** `external` (default): validate pull requests from forks only; `all`: every pull request. */
    readonly pullRequests?: 'external' | 'all';
    readonly release?: ReleaseConfig;
    /** Commands moved to `.github/scripts/gha-gen`: one-line bash commands longer than `width` (80) by more than a tenth, and the steps named by the patterns. */
    readonly scripts?: { readonly width?: number; readonly always?: readonly string[]; readonly never?: readonly string[] };
    /** Days GitHub keeps artifacts (30) and task reports (7). */
    readonly retention?: { readonly artifacts?: number; readonly reports?: number };
    readonly documentation?: DocsConfig;
    readonly mergeQueue?: boolean;
    readonly changes?: {
        readonly ignore: readonly string[];
    };
    readonly scheduled?: string;
    readonly actions?: Readonly<Record<string, string>>;
    /** Managed `.github/renovate.json5`: on by default; an object replaces top-level Renovate settings. */
    readonly renovate?: boolean | Readonly<Record<string, unknown>>;
}
export interface ModuleContext {
    readonly id: string;
    readonly path: string;
    readonly profile: string;
    readonly options: Readonly<Record<string, unknown>>;
    readonly action: (id: string) => string;
    /** Days to keep an artifact that does not say (`retention.artifacts`). */
    readonly retentionDays: number;
}
/** An ecosystem adapter is independent of the planner and emitter. */
export interface EcosystemModule {
    readonly profiles: readonly string[];
    contribute(context: ModuleContext): readonly LogicalTask[];
}
export const defineConfig = <T extends Configuration>(config: T): T => config;
