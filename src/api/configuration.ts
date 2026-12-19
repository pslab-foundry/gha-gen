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
    readonly artifact?: string;
    readonly secrets?: Readonly<Record<string, string>>;
    readonly command?: string;
    readonly setup?: readonly Step[];
    readonly permissions?: Readonly<Record<string, 'read' | 'write' | 'none'>>;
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
        readonly failFast?: boolean;
        /** Task id patterns (`*` wildcard) of known-to-fail combinations. */
        readonly expectedFailures?: readonly string[];
        /** Job id patterns (`*` wildcard) to `timeout-minutes`, overriding `timeoutMinutes`. */
        readonly timeouts?: Readonly<Record<string, number>>;
    };
    readonly branches?: {
        readonly stable?: readonly string[];
    };
    readonly release?: ReleaseConfig;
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
}
/** An ecosystem adapter is independent of the planner and emitter. */
export interface EcosystemModule {
    readonly profiles: readonly string[];
    contribute(context: ModuleContext): readonly LogicalTask[];
}
export const defineConfig = <T extends Configuration>(config: T): T => config;
