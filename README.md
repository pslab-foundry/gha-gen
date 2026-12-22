# gha-gen

[![npm](https://img.shields.io/npm/v/@pslab-foundry/gha-gen.svg)](https://www.npmjs.com/package/@pslab-foundry/gha-gen)
[![CI](https://github.com/pslab-foundry/gha-gen/actions/workflows/ci.yml/badge.svg?branch=master)](https://github.com/pslab-foundry/gha-gen/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)

**Describe your project in a dozen lines. Get GitHub Actions workflows you can read, review and trust.**

`gha-gen` compiles a short configuration into complete CI/CD: test matrices, a single required check, semantic releases and parallel publication. Runtime versions and runner images are resolved when you generate, actions are pinned to commit SHAs, and the output is plain YAML that you commit, read and may edit.

## In a nutshell

```yaml
# gha.config.yaml
schemaVersion: 1
profile: python-uv
options:
  versions: ['>=3.12']
  os: [ubuntu-latest, windows-latest, macos-latest]
release:
  provider: semantic-release
  managed: true
  publish:
    pypi: {type: pypi, component: project}
```

`gha-gen generate` turns this into:

```text
Build                     ← static checks, first; the tests wait for it
Test · Ubuntu 26.04 · Python 3.12–3.15
Test · Windows 2025 · Python 3.12–3.15
Test · macOS 26 · Python 3.12–3.15
Gate                      ← the one check to require
Release                   ← stable branches only, after the gate
Publish · pypi            ← its own workflow: re-run it alone, recorded as a deployment
Release summary
```

plus the semantic-release and Renovate configurations and a lock file. Twelve interpreter/OS combinations run in three jobs, and the gate summarizes them in one grid.

## Why gha-gen

- **Build, Test, Release.** Compilation and static checks run first; tests start only if they pass, and releases only after every test passed.
- **One required check.** Every job reports to `Gate`, whose summary shows a pass/fail grid per stage.
- **Validated once.** Every branch push is validated. Pull requests from forks get their own run; pull requests from the team rely on their branch's run instead of validating twice.
- **Releases that wait for green.** semantic-release runs on stable branches once the gate passes. Each registry is published by its own workflow, in parallel, and can be re-run on its own.
- **Current, never floating.** `>=3.12`, `lts>=22` and `ubuntu-latest` become concrete versions and images when you generate; new ones arrive when you regenerate.
- **Readable and yours.** Names say what runs, long scripts live in `.github/scripts/`, and your edits to generated files are merged into the next regeneration.
- **Secure by default.** Actions pinned to verified SHAs, explicit least-privilege permissions, output clean under actionlint and zizmor.

## Get started

```sh
npm install --save-dev @pslab-foundry/gha-gen
npx gha-gen init   # detect the profile, write a starting configuration
npx gha-gen diff                            # preview the generated files
npx gha-gen generate                        # write them
npx gha-gen secrets --stub                  # list the secrets they still need in .env
```

Commit the configuration with everything it generates. `gha-gen check` fails when the files drift from the configuration.

Requires Node.js 22 or newer. Releases are published to npm and, as a mirror, to GitHub Packages.

## Profiles

| Profile | Builds and tests with |
|---|---|
| `python-uv` | uv, Poe tasks, coverage |
| `typescript-npm`, `node-npm` | npm scripts |
| `kotlin-jvm`, `gradle-plugin` | Gradle, Java version and vendor matrices |
| `kotlin-mpp`, `kotlin-mpp-native` | Gradle, with JS and host-specific Native targets |
| `latex-paper`, `latex-presentation`, `latex-proposal` | latexmk, Make or DanySK's document action |
| `generic` | Your own commands |

Components combine profiles in one workflow. Publication targets npm, PyPI, Maven Central, GitHub Packages, Docker registries and custom commands. See the [examples](examples/).

## Commands

| Command | Purpose |
|---|---|
| `inspect`, `init` | Detect the profile and write a starting configuration |
| `explain`, `plan`, `render` | Show how tasks map to jobs, as text or YAML |
| `graph` | Draw the workflows as a Mermaid flowchart: `--detail logical` (stages and the workflow files they map to) or `physical` (the default: jobs and their dependencies), refined with `+steps`, `+actions` (with their inputs), `-stages` and the like; `--expand ID,...` opens single blocks one level deeper |
| `ui` | Explore the graph in the browser (drag, scroll and pinch to move and zoom, click a block to open or close it), compare execution strategies, and try configuration changes, unset keys included, before saving them or regenerating the workflows |
| `diff`, `generate`, `check` | Preview, write or verify the generated files |
| `validate` | Structural checks, optionally with actionlint and zizmor |
| `secrets` | Report missing secrets, stub them in `.env`, upload them with `gh` |
| `timeouts` | Suggest job time budgets from recent runs |

Every command takes `--root DIR` and `--config FILE`. The [configuration schema](schemas/config.schema.json) gives editor completion for YAML and JSON alike.

## Learn more

- [Configuration reference](docs/configuration.md): every profile and option
- [Operations](docs/operations.md): adoption, release settings and maintenance
- [Architecture](docs/architecture.md): the compiler and its API for custom ecosystems
- [Development](docs/development.md): building and testing gha-gen

Every profile runs on GitHub-hosted runners in gha-gen's acceptance repositories, including publication to GitHub Packages and GHCR; gha-gen itself is published to npm with trusted publishing. Publication to Maven Central, PyPI and Docker Hub, and Pages deployment, are not yet exercised there: review credentials before enabling them.

## License

[Apache License 2.0](LICENSE)
