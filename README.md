# gha-gen

**Composable GitHub Actions workflow generation for heterogeneous repositories.**

`gha-gen` compiles a high-level repository configuration into a readable, deterministic GitHub Actions workflow. Describe the build, testing and delivery capabilities of a project; choose how to allocate them to runners. Keep the generated YAML in Git and regenerate it when the configuration changes.

The compiler is written in strict TypeScript and has no runtime npm dependencies. It runs on Node.js 22 or newer and does not need to execute your Gradle, Python or LaTeX build to generate a workflow.

## Features

- Kotlin/JVM and Kotlin Multiplatform: Gradle build, lint and test tasks; Java version/vendor matrices; explicit multi-toolchain tasks, legacy JVM tests, Kotlin/JS and host-specific Native tasks. DanySK's build-check-deploy action is the default backend.
- Python: uv, locked dependency environments, Poe, compatibility tests and coverage artifacts.
- JavaScript/TypeScript: npm lockfiles, Node version compatibility and configurable scripts.
- LaTeX: latexmk, Make or DanySK's document discovery action; document variants, preprocessing and PDF artifacts.
- Generic commands and multi-component repositories for other ecosystems.
- Parallel, by-runtime or compact runner allocation. The requested logical compatibility checks remain identifiable after grouping.
- Stable validation gate; optional internal change detection that avoids leaving required checks pending.
- Managed semantic-release (generated configuration, changelog, GitHub release with validated assets) followed by independent, retryable publication workflows for npm, PyPI, Gradle/Maven Central, GitHub Packages, Docker registries or custom commands; external semantic-release or immutable timestamp releases; optional documentation build and GitHub Pages deployment.
- Deterministic generation, a managed-file lock, conflict detection, previews and drift checks.
- A programmatic API for custom ecosystem adapters, workflow composition and execution planning.

## Quick start

### Run from source

```sh
git clone https://github.com/pslab-foundry/gha-gen.git
cd gha-gen
npm ci
npm test
npm link
```

If you have the repository locally but it has not yet been pushed, start at `npm ci`. `npm link` makes the `gha-gen` command available locally. Once the package is published to npm, a consumer can instead use `npm install --save-dev @pslab-foundry/gha-gen` and `npx gha-gen`.

### Generate a workflow

In a project repository:

```sh
gha-gen inspect
gha-gen init --profile python-uv
gha-gen explain
gha-gen diff
gha-gen generate
gha-gen check
```

`init` creates `gha.config.json`, or a YAML file with `--config gha.config.yaml`. Review it before generating. Commit the configuration, `.github/workflows/ci.yml`, the scripts under `.github/scripts/`, `.github/renovate.json5` and `.github/gha-gen.lock.json` to your project. You may edit the generated files: regeneration keeps your edits (action versions, commands, added steps and jobs) by merging them with the new output, and asks whether to overwrite them or cancel when they overlap the generator's changes. `generate` refuses to overwrite an existing unmanaged workflow at its output path; back up or rename it before adopting the generator.

### Example: Python with uv

```json
{
  "schemaVersion": 1,
  "profile": "python-uv",
  "options": {
    "versions": ["3.11", "3.12", "3.13", "3.14"],
    "os": ["ubuntu-latest", "windows-latest", "macos-latest"]
  },
  "execution": { "strategy": "by-runtime" }
}
```

This produces twelve logical interpreter/OS tests plus one static-check task. By default, the first Linux interpreter also collects coverage instead of running a redundant ordinary test. The tests and static check are allocated to three OS-specific jobs, plus a stable validation gate. Each interpreter has a separate environment and shares uv's dependency cache.

## Profiles

| Profile | Build or test contract |
|---|---|
| `kotlin-jvm`, `gradle-plugin` | Gradle `assemble`, `check`, `test` by default |
| `kotlin-mpp`, `kotlin-mpp-native` | Gradle `assemble`, `check`, `jvmTest`; opt-in JS and Native suites |
| `python-uv` | `uv sync --locked`, Poe `static-checks`, `test`, coverage tasks |
| `typescript-npm`, `node-npm` | `npm ci`, `npm run test` (or selected scripts) |
| `latex-paper`, `latex-presentation` | latexmk by default; optional Make or DanySK backend |
| `latex-proposal` | Make, `make ci` by default |
| `generic` | Explicit setup and command sequence |

See the [configuration reference](docs/configuration.md) and [complete examples](examples/). Components can combine profiles in a single workflow.

## Commands

| Command | Description |
|---|---|
| `inspect` | Show candidate profiles, detection evidence and suggested options |
| `init [--profile NAME]` | Create a JSON configuration without overwriting existing files |
| `plan` | Print the logical-to-physical allocation in JSON |
| `explain` | Explain grouping and dependency allocation |
| `graph` | Export a DOT graph of the physical workflow |
| `render` | Print generated YAML without changing files |
| `validate [--actionlint] [--zizmor]` | Run structural validation and optional installed external linters |
| `diff` | Preview managed-file changes |
| `generate` | Create, update and remove owned files safely, keeping edits; `--overwrite` replaces conflicting edits without asking |
| `secrets` | Report the secrets the workflows use but the repository lacks; `--stub` lists them in `.env` (or `--file`), `--set` uploads them from it |
| `timeouts [--runs N]` | Suggest per-job `execution.timeouts` from recent successful runs (uses `gh`) |
| `check` | Return a nonzero exit code when generated files drift or conflict |

All commands accept `--root DIR` and `--config FILE`. Without `--config`, the CLI uses whichever single file among `gha.config.yaml`, `gha.config.yml` and `gha.config.json` exists in the selected root, and refuses to guess when several exist. YAML and JSON are equivalent; the format follows the file extension. Editors can use the [configuration schema](schemas/config.schema.json) for both, e.g. with a `# yaml-language-server: $schema=...` comment.

## Documentation

- [Configuration reference](docs/configuration.md): every supported profile and option.
- [Architecture and public API](docs/architecture.md): logical tasks, physical plans, extensibility and security boundaries.
- [Operation and adoption](docs/operations.md): release settings, migration, maintenance and verification.
- [Reference repositories](docs/reference-projects.md): examples and their provenance.
- [Development](docs/development.md): build, testing and packaging.

## Current limitations

This version generates one workflow and does not manage existing release configuration files. It does not infer a full Gradle project model, provision Gradle test toolchains automatically, implement successful-test-result memoization, collect historical CI metrics or perform cost-based optimisation. It provides deterministic grouping heuristics and build-tool caching. Built-in actions are pinned to verified commit SHAs; actions inside composite actions are not re-pinned. Generated workflows have not been executed against the reference projects on GitHub Actions. Review task names, runner labels, toolchain availability and release credentials before enabling delivery.

## License

Apache License 2.0. See [LICENSE](LICENSE).
