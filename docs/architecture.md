# Architecture and API

## Compiler pipeline

```text
Configuration -> ecosystem adapters -> logical task DAG
               -> deterministic allocation -> physical jobs and steps
               -> optional matrix folding
               -> orchestration, delivery and documentation
               -> structural validation -> script extraction -> YAML emission
               -> reconciliation (three-way merge with edits)
```

The compiler is language-independent. An ecosystem adapter translates a project component into operations. The core planner sees task IDs, dependencies, execution requirements and setup compatibility, not Kotlin or Python syntax. Adapters describe each task by stage, component, platform and variant; ids and every display name (jobs, steps, matrix keys, the gate grid, `graph`) are derived from these dimensions in one place (`src/internal/model/naming.ts` for ids, `src/internal/compiler/naming.ts` for labels), so they follow one convention whatever the ecosystem. Lowering translates the planned jobs to GitHub Actions. Release, documentation and change detection are orchestration extensions added around the validation graph.

### Source layout

| Path | Responsibility |
|---|---|
| `src/api/` | Public contracts and exports |
| `src/internal/model/` | DAG algorithms, planner, validation and YAML serialization |
| `src/internal/ecosystems/` | Gradle, uv, npm, LaTeX and generic adapters |
| `src/internal/compiler/` | Configuration resolution, action catalog, lowering and delivery |
| `src/internal/reconciliation/` | Discovery, managed-file lifecycle and three-way merge |
| `src/internal/secrets/` | Secret references of workflows and env files |
| `src/cli.ts` | Command-line adapter |
| `test/` | Unit, integration, regression and golden tests |

## Public API

Import from `@pslab-foundry/gha-gen`, not from internal file paths. The package exports ESM JavaScript and TypeScript declarations.

```typescript
import { compile, defineConfig, emitYaml } from "@pslab-foundry/gha-gen";

const config = defineConfig({
    schemaVersion: 1,
    profile: "python-uv",
    options: { versions: ["3.11", "3.12"] },
    execution: { strategy: "by-runtime" },
});
const result = compile(config);
console.log(result.tasks.length);
console.log(result.plan.jobs.length);
console.log(emitYaml(result.workflow));
```

### Contracts

- `Configuration`, `ComponentConfig`, `EcosystemModule`, `ModuleContext`: input and extension contracts.
- `LogicalTask`, `Operation`, `ExecutionPlan`, `PlannedJob`: logical computation and allocation.
- `Workflow`, `Job`, `Step`, `Permissions`, `YamlValue`: supported physical model.
- `ChangePlan`, `FileChange`: filesystem reconciliation contracts; `ChangePlan.conflicts` lists files whose edits overlap the generator's changes.
- `HistoricJob`, `estimateTimeouts`: per-job time budgets from past successful runs.
- `parseConfiguration`: reads YAML or JSON configuration text, choosing the format by file name.
- `compile`, `planTasks`, `validateWorkflow`, `emitYaml`, `expression`, `selectValidation`: compiler/model functions.
- `generateFiles`, `reconcile`, `applyChanges`, `inspectRepository`: repository operations.
- `builtinModules`: built-in profile registry, which can be extended for programmatic compilation.

The public workflow model intentionally covers the generated subset of GitHub Actions, rather than pretending to implement its entire evolving schema. External tools can validate additional platform rules.

### Custom ecosystem adapter

```typescript
import type { EcosystemModule } from "@pslab-foundry/gha-gen";
import { builtinModules, compile } from "@pslab-foundry/gha-gen";

const cargo: EcosystemModule = {
    profiles: ["rust-cargo"],
    contribute(ctx) {
        return [{
            id: `${ctx.id}_check`,
            name: "Cargo checks",
            runner: "ubuntu-latest",
            family: "rust",
            backend: "shell",
            setupKey: `rust:${ctx.path}`,
            trust: "validation",
            permissions: { contents: "read" },
            needs: [],
            operations: [{
                kind: "command",
                command: "cargo test --locked",
                cwd: ctx.path,
            }],
            origin: "rust-cargo",
        }];
    },
};

const result = compile(
    { schemaVersion: 1, profile: "rust-cargo" },
    [...builtinModules, cargo],
);
```

Extension modules run as trusted local TypeScript/JavaScript. They must provide stable task IDs and truthful compatibility requirements. The CLI has a fixed built-in registry; custom adapters are accessible via the programmatic API. A `steps` operation can supply explicit GitHub action steps. A `command` operation uses Bash and optionally sets a working directory and environment. Validation tasks cannot request write permissions, conditional execution at job level or explicit secret contexts.

## Allocation invariants

The DAG is checked for duplicate IDs, missing references and cycles. Tasks are topologically ordered deterministically. Grouping requires equal stage, runner, backend, setup key, setup steps, backend options, trust, permissions, condition and logical predecessor set; by-runtime additionally requires equal runtime family. Isolated or privileged tasks never merge. The `matrix` strategy starts from one job per task and then folds single-task jobs into one GitHub job matrix when replacing their task id, platform (display name and runner label) and runtime values (`LogicalTask.variant.matrix`) with `${{ matrix.* }}` placeholders yields the same job; instantiating a cell therefore reproduces exactly the job it replaces, and jobs that would need placeholders where GitHub does not evaluate expressions (job `if`, `needs`, permissions, step ids and `uses`) are not folded. This is a conservative grouping rule: it avoids arbitrary graph contraction and the resulting quotient cycles. The planner constructs and validates the physical dependency graph again.

Every selected logical task is assigned exactly once. The result contains original tasks so that coverage requirements can be audited independently of physical runner count. Reporting records command/step outcomes, not a proof that a build tool actually executed all intended tests. Gradle toolchain and skip policy must be enforced by the project.

The generic lowering layer uses explicit step outcome conditions so a failed suite need not suppress later independent suites. A suite report fails if required steps did not succeed. The DanySK lowering uses one composite invocation and a Bash driver that retries each suite separately. Backend options, command environment and working-directory assumptions matter to safe grouping; custom adapters must not claim compatibility when setup or state is incompatible.

## Filesystem lifecycle

```typescript
import { generateFiles, reconcile, applyChanges } from "@pslab-foundry/gha-gen";
const files = generateFiles({ schemaVersion: 1, profile: "python-uv" });
const plan = reconcile("/path/to/repository", files);
console.log(plan.changes.map(({ path, kind }) => ({ path, kind })));
// Throws if plan.conflicts is not empty, unless the edits may be overwritten.
applyChanges(plan, { overwrite: false });
```

Multi-line bash scripts are written to managed files under `.github/scripts/gha-gen/` (one file per distinct script) and run with `bash`, so the workflow holds one-line commands only. Per-task reporting and Gradle suite execution use shared scripts parameterised by environment variables. Jobs that run scripts without a full checkout get a sparse checkout of `.github/scripts/gha-gen`. Scripts for other shells stay inline. Comments (`compiler/comments.ts`) introduce each file and job, and explain once each input whose reason does not show. They derive from the configuration alone, and are attached to YAML nodes, so they never end up inside a script.

The generated header and SHA-256 lockfile establish file ownership. Reconciliation checks all conflicts before writing. Application verifies snapshots again, then uses atomic replacement per file. This is not a multi-file transaction or protection against malicious concurrent filesystem access. Unrelated files are preserved. The lock also stores each file as last generated (deflated, base64). Regeneration merges hand edits into the new output with a line-based three-way merge against that base: changes of the two sides to different regions, or identical changes, combine; overlapping different changes are conflicts, which are applied only when the caller asks to overwrite them. Action refs on `uses:` lines are aligned first: a ref changed in the repository (for example by Renovate) stays as long as the generator still emits the ref of the base, and when the catalog or an override changes it, the generator's ref wins. An edited file the generator no longer produces is a conflict as well. Locks written by earlier versions have no bases; their files can be regenerated only while unedited apart from action refs. Windows line endings in a checkout are not treated as edits.

## Security boundaries

Generation does not run project commands. Generated workflows do, so configuration, repository code and custom adapters are trusted inputs. Default validation jobs use `contents: read` with nonpersisted checkout credentials. Releases run only on configured stable branches after successful validation. Timestamp publication downloads validated artifacts without executing repository code. External semantic-release may execute the project's release scripts, so protect its branches and dependencies. Managed semantic-release runs pinned npm packages through `npx` with `contents: write`; each publication workflow, called by the CI workflow, runs from the release tag in its own environment with only the permissions its destination needs, receiving only the secrets that destination maps. `gha-gen secrets` passes secret values to `gh` on standard input and never prints them. Explicit secret expressions are rejected in generated validation tasks, but this is not a complete security analysis of arbitrary shell commands or third-party actions.

The action catalog centralizes action references pinned to commit SHAs, records each pin's release tag, and accepts overrides. Transitive action security requires separate auditing; generated workflow validation can invoke installed actionlint and zizmor.
