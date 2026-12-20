# gha-gen

**Composable GitHub Actions workflow generation for heterogeneous repositories.**

`gha-gen` compiles a high-level repository configuration into a readable, deterministic GitHub Actions workflow. Describe the build, testing and delivery capabilities of a project; choose how to allocate them to runners. Keep the generated YAML in Git and regenerate it when the configuration changes.

The compiler is written in strict TypeScript; its only runtime dependency is the `yaml` package. It runs on Node.js 22 or newer and does not need to execute your Gradle, Python or LaTeX build to generate a workflow.

## Features

- Kotlin/JVM and Kotlin Multiplatform: Gradle build, lint and test tasks; Java version/vendor matrices; explicit multi-toolchain tasks, legacy JVM tests, Kotlin/JS and host-specific Native tasks. DanySK's build-check-deploy action is the default backend.
- Python: uv, locked dependency environments, Poe, compatibility tests and coverage artifacts.
- JavaScript/TypeScript: npm lockfiles, Node version compatibility and configurable scripts.
- LaTeX: latexmk, Make or DanySK's document discovery action; document variants, preprocessing and PDF artifacts.
- Generic commands and multi-component repositories for other ecosystems.
- Parallel, by-runtime, compact or GitHub job-matrix runner allocation. The requested logical compatibility checks remain identifiable after grouping, and per-task reports (with JUnit test counts) are summarised by the gate.
- Runtime version sets (`>=3.12`, `lts>=22`) and floating runner labels (`ubuntu-latest`) resolved to concrete versions and images at generation time; declared known-to-fail combinations that are flagged once they start passing.
- Readable workflows: names built stage first from component, platform and runtime (`Test · Windows 2025 · Python 3.12–3.14`, steps like `3.13 › Test`), one-line commands with multi-line scripts in `.github/scripts/`, default time budgets.
- Every branch push is validated, and pull requests from forks by their own run, behind one required `Gate` check; team pull requests defer to their branch push instead of validating twice. Optional change detection skips documentation-only pushes without leaving required checks pending.
- Managed semantic-release (generated configuration, changelog, GitHub release with validated assets) followed by parallel, independently retryable publication workflows, called by CI and recorded as deployments, for npm, PyPI, Gradle/Maven Central, GitHub Packages, Docker registries or custom commands; external semantic-release or immutable timestamp releases; optional documentation build and GitHub Pages deployment.
- Deterministic generation, previews and drift checks. Generated files stay editable: regeneration merges your edits with the new output and asks before overwriting conflicting ones.
- A generated Renovate configuration, a `secrets` command that reports, stubs and uploads the secrets workflows need, and job time budgets suggested from past runs.
- A programmatic API for custom ecosystem adapters, workflow composition and execution planning.

## Quick start

### Install from GitHub Packages

Releases are published to the GitHub Packages npm registry. Point the `@pslab-foundry` scope at it, with a token that can read packages (for example `gh auth token` after `gh auth refresh -s read:packages`):

```sh
echo "@pslab-foundry:registry=https://npm.pkg.github.com" >> .npmrc
echo "//npm.pkg.github.com/:_authToken=\${GITHUB_TOKEN}" >> ~/.npmrc
npm install --save-dev @pslab-foundry/gha-gen
npx gha-gen --help
```

### Run from source

```sh
git clone https://github.com/pslab-foundry/gha-gen.git
cd gha-gen
npm ci
npm test
npm link
```

`npm link` makes the `gha-gen` command available locally.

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

`init` creates `gha.config.json`, or a YAML file with `--config gha.config.yaml`. Review it before generating. Commit the configuration and every generated file to your project: the workflows under `.github/workflows/`, the scripts under `.github/scripts/`, `.github/renovate.json5`, `.releaserc.yaml` for managed releases, and `.github/gha-gen.lock.json`. You may edit the generated files: regeneration keeps your edits (action versions, commands, added steps and jobs) by merging them with the new output, and asks whether to overwrite them or cancel when they overlap the generator's changes. `generate` refuses to overwrite an existing unmanaged workflow at its output path; back up or rename it before adopting the generator.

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

This produces twelve logical interpreter/OS tests plus one static-check task. By default, the first Linux interpreter also collects coverage instead of running a redundant ordinary test. The static check gets its own job and the tests one job per OS, plus a stable validation gate. Jobs are named stage first, then platform and runtimes, as in `Test · Windows 2025 · Python 3.11–3.14`, and the gate's summary shows one grid of results per stage. Each interpreter has a separate environment and shares uv's dependency cache.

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
| `init [--profile NAME]` | Create a configuration (JSON, or YAML with `--config gha.config.yaml`) without overwriting existing files |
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

gha-gen does not infer a full Gradle project model, provision Gradle test toolchains automatically, memoize successful test results or perform cost-based optimisation; it provides deterministic grouping heuristics, build-tool caching and history-based timeout suggestions. It adopts an existing external semantic-release setup as is, or generates its own (`managed: true`); it does not edit other release configuration. Built-in actions are pinned to verified commit SHAs; actions inside composite actions are not re-pinned. Every built-in profile has run on GitHub-hosted runners in scratch acceptance repositories, and publication to GitHub Packages (npm, Maven) and GHCR has been exercised; Maven Central, npmjs, PyPI and Docker Hub publication and Pages deployment have not, and the reference projects have not been migrated. Review task names, runner labels, toolchain availability and release credentials before enabling delivery.

## License

Apache License 2.0. See [LICENSE](LICENSE).
