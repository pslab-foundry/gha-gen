# gha-gen

[![npm](https://img.shields.io/npm/v/@pslab-foundry/gha-gen.svg)](https://www.npmjs.com/package/@pslab-foundry/gha-gen)
[![CI](https://github.com/pslab-foundry/gha-gen/actions/workflows/ci.yml/badge.svg?branch=master)](https://github.com/pslab-foundry/gha-gen/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)

**Composable GitHub Actions workflow compiler and inspector**

Most software projects share the same conceptual CI/CD pipeline: static checks, then build, then test, then release. The technical details differ with the platform and the language, though, and GitHub Actions syntax is verbose and low-level, so the same stages end up reimplemented in every repository. As a project grows, you may also want to change how those stages map onto workflows, jobs and steps. And it helps to see the workflows as a graph, and compare alternatives, before pushing.

gha-gen does all of that. One high-level YAML file describes the CI/CD stages, starting from conventional profiles that you can override, and gha-gen compiles it into GitHub Actions workflows and scripts.

![The gha-gen explorer: execution strategies compared side by side, what-if edits of the configuration, and the generated workflows drawn as stages, jobs and waves](docs/images/explorer.webp)

## The pipeline

Every profile follows the same stages and makes the same technical choices:

- **Static checks.** Linters and bug finders run first, in the `Build` job, together with compilation. Nothing else starts unless they pass.
- **Build.** The project is compiled once, before any test runs, by the build commands of its profile.
- **Test.** Tests run on several operating systems (Linux, Windows, macOS) and runtime versions (Node, Python, Java), grouped into as many jobs as the chosen execution strategy says. A single `Gate` job collects the results into a pass/fail grid, and it is the only check branch protection needs to require.
- **Release.** [semantic-release](https://semantic-release.gitbook.io) derives the next version from Conventional Commits and publishes a GitHub release once the gate passes on a stable branch. Each registry (npm, PyPI, Maven Central, GitHub Packages, Docker registries, or your own command) is published by a workflow of its own, in parallel, and can be re-run alone. With `dryRun`, other branches preview the next release.
- **Renovate.** A generated [Renovate](https://docs.renovatebot.com) configuration keeps action pins and runtime releases current, within what your configuration leaves open, and regeneration keeps its updates instead of reporting conflicts.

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

It also writes the semantic-release and Renovate configurations and a lock file. Twelve interpreter and OS combinations run in three jobs, and the gate sums them up in one grid.

## Features

- **Profiles you can override.** Each profile brings conventional commands for its platform. Change any of them, add setup steps, or combine several components, each with its own profile, in one pipeline.
- **Execution strategies.** The same stages can map onto jobs in several ways: `parallel` (one job per OS and version), `by-runtime`, `compact` (one job per OS, running every version in turn) or `matrix`. Switching between them is a one-line change.
- **A graphical inspector.** `gha-gen ui` draws the workflows as stages, workflows, jobs, steps and actions, and shows which jobs run in parallel, wave by wave. It compares the execution strategies by jobs, runners and waves, and lets you try configuration changes, defaults included, before saving them or regenerating the workflows. `gha-gen graph` prints the same graph as a Mermaid flowchart.
- **Exact versions, kept current.** `>=3.12`, `lts>=22` and `ubuntu-latest` become concrete release lines and images when you generate. Each line then runs its latest known release (`22` runs `22.24.0`), and Renovate updates only what your configuration left open: `22` may move to any `22.y.z`, while `22.21.1` stays as written.
- **Readable and yours.** Job names say what runs, long commands become scripts under `.github/scripts/`, and edits you make to generated files are merged into the next regeneration. `gha-gen check` fails when the files drift from the configuration.
- **Validated once.** Every branch push is validated. Pull requests from forks get their own run, while pull requests from the team rely on their branch's run instead of validating twice.
- **Secure by default.** Actions are pinned to verified commit SHAs, permissions are explicit and least-privilege, and the output passes actionlint and zizmor.

## Get started

gha-gen requires Node.js 22 or newer.

```sh
npm install --save-dev @pslab-foundry/gha-gen
npx gha-gen init        # detect the profile and write a starting gha.config.yaml
npx gha-gen ui          # explore the workflows it describes, at http://127.0.0.1:4173
npx gha-gen diff        # preview the generated files
npx gha-gen generate    # write them
npx gha-gen secrets --stub   # list the secrets they still need in .env
```

Commit the configuration together with everything it generates, then mark `Gate` as the required check of your stable branches. To change the pipeline later, edit `gha.config.yaml` (or try the change in `gha-gen ui`) and run `gha-gen generate` again.

gha-gen is published to npm and, as a mirror, to GitHub Packages.

## Profiles

| Profile | Builds and tests with |
|---|---|
| `python-uv` | uv, Poe tasks, coverage |
| `typescript-npm`, `node-npm` | npm scripts |
| `kotlin-jvm`, `gradle-plugin` | Gradle, Java version and vendor matrices |
| `kotlin-mpp`, `kotlin-mpp-native` | Gradle, with JS and host-specific Native targets |
| `latex-paper`, `latex-presentation`, `latex-proposal` | latexmk, Make or DanySK's document action |
| `generic` | Your own commands |

See the [examples](examples/) for complete configurations.

## Commands

| Command | Purpose |
|---|---|
| `inspect`, `init` | Detect the profile and write a starting configuration |
| `ui` | Explore the workflows in the browser, compare execution strategies, and try configuration changes before saving them or regenerating |
| `graph` | Print the workflows as a Mermaid flowchart, at the `logical` or `physical` level of detail, optionally down to steps and actions |
| `explain`, `plan`, `render` | Show how tasks map to jobs, as text or YAML |
| `diff`, `generate`, `check` | Preview, write or verify the generated files |
| `validate` | Run structural checks, optionally with actionlint and zizmor |
| `secrets` | Report missing secrets, stub them in `.env`, upload them with `gh` |
| `timeouts` | Suggest job time budgets from recent runs |

Every command takes `--root DIR` and `--config FILE`, and `gha-gen --help` lists their options. The [configuration schema](schemas/config.schema.json) gives editor completion for YAML and JSON alike.

## Learn more

- [Configuration reference](docs/configuration.md): every profile and option
- [Operations](docs/operations.md): adoption, release settings and maintenance
- [Architecture](docs/architecture.md): the compiler and its API for custom ecosystems
- [Development](docs/development.md): building and testing gha-gen

Every profile runs on GitHub-hosted runners in gha-gen's acceptance repositories, including publication to GitHub Packages and GHCR. gha-gen itself is generated by gha-gen, and published to npm with trusted publishing. Publication to Maven Central, PyPI and Docker Hub, and Pages deployment, are not yet exercised there, so review credentials before enabling them.

## License

[Apache License 2.0](LICENSE)
