# gha-gen implementation plan

Goal: a deterministic, language-independent CI/CD compiler for GitHub Actions, with configurable runner allocation and safe repository maintenance. Initial ecosystems: Kotlin/Gradle, Python/uv/Poe, Node/npm, LaTeX/Make. Reference conventions: kt-mpp, kt-math, 2p-kt, template-python-project-uv, recent collaborator paper repositories and template-horizon-ria-latex. See the architecture and reference fixtures added during development. This is a staged prototype, not a claim of production parity.

## M0 — Bootstrap
- [x] npm/TypeScript ESM, strict typing, public API separate from implementation, Node test runner
- [x] Conventional commits with separate red test and green implementation commits
- [ ] Reproducible dependencies, self-hosted CI, release and Renovate setup
  - [x] Exact development dependency versions and registry lock, generated self-CI and Renovate config
  - [x] Registry-verified lock integrity and networked npm ci
  - [ ] Automated npm publication of gha-gen

## M1 — Workflow model and emission
- [x] Typed GitHub Actions workflow/job/step model, structured expression handling
- [x] Deterministic YAML serialization; no YAML string templates
  - [x] Idiomatic block YAML via the `yaml` package; coercion-safe quoting verified by YAML 1.1/1.2 round trips
  - [x] Conventional job/step key order and command-derived step names
- [x] Validation of job references, cycles and step shapes; optional actionlint/zizmor
  - [x] actionlint, shellcheck and zizmor enforced in tests for every reference workflow; action input contracts checked against recorded action metadata

## M2 — Logical task graph and composition
- [x] Logical task/operation model with stable identities, dependencies, environments, trust, permissions
- [ ] Ecosystem modules and profiles, capability/requirement checks, custom extension API
  - [x] Built-in profile registry, generic tasks and programmatic ecosystem adapters
  - [ ] Capability-provider resolution, dependency/conflict declarations between independently selectable modules
- [x] Configuration validation, schema and multi-component repositories
- [ ] YAML input, TOML/Gradle/npm introspection, precedence and migrations
  - [x] JSON input, built-in defaults, explicit config and conservative profile hints
  - [x] YAML reader (strict 1.2 core schema), configuration file discovery and JSON Schema checks of all examples
  - [x] Option hints from `requires-python`, npm scripts and the Kotlin Multiplatform plugin
  - [ ] Full TOML/Gradle metadata parsing, monorepo discovery and migration commands
- [x] Shared dispatcher, explicit event policy, stable required check, conservative change detection and merge queue

## M3 — Ecosystem backends
- [x] Gradle: DanySK default, direct Gradle alternative, lint, JVM compatibility, custom tasks
- [x] Python: setup-uv, locked sync, Poe checks/tests/coverage, multiple isolated interpreters
- [x] Node: setup-node, npm ci, build/test scripts; self-host generator CI
- [x] LaTeX: Make, latexmk and DanySK compilation, explicit roots/variants, custom preprocessing/checks
- [ ] Optional template initialization; no implicit changes to existing project files
  - [x] Safe local config init; no implicit edits to Gradle, pyproject or package.json
  - [ ] One-shot template renaming workflow

## M4 — Execution optimisation
- [x] Parallel and grouped-by-runtime allocation; keep logical coverage and dependency/permission boundaries
- [x] Compact/manual allocation and configurable fail-fast, separate reports per suite
  - [x] Compact strategy; within-job fail-fast; simple individual task outcome summaries
  - [x] Cancellation of superseded pull request runs; optional job time budget
  - [x] Explicit manual allocation (`execution.groups`), structured per-task report artifacts
- [ ] Gradle multi-JVM plugin adapter with explicit task/toolchain mapping; vendor-specific availability checks
  - [x] Explicit vendor/version task mapping and legacy JVM property overrides
  - [ ] Automatic adapter discovery, actual runtime/vendor assertion and unexpected Gradle skip detection
- [x] Node/Python toolchain switching and environment isolation
- [ ] Weighted cost/makespan optimizer, history-based estimates, resource and duration budgets

## M5 — Advanced testing
- [x] Kotlin/JS compatibility and host-aware Kotlin/Native tests
- [x] Legacy JVM compatibility, vendor matrices, E2E and custom setup commands
- [ ] Test-result memoization with trustworthy full fingerprints and fine-grained records

## M6 — Release and publication
- [x] External semantic-release integration, isolated privileges, explicit secrets and branch gating
- [ ] Timestamp/Git revision release strategies, immutable document releases and artifact reuse
  - [x] UTC run-timestamp version plus run ID; exact validated SHA; immutable asset delivery
  - [x] Multiple release artifacts with a cross-artifact file name check
  - [ ] Separate Git tag/SHA/document-version/custom versioning providers
- [x] ~~Managed semantic-release configurations, destination-specific retries/recovery, structured release outputs~~ (done in M11: managed `.releaserc.yaml`, per-destination publication workflows with failure issues and manual retry, `version`/`tag` outputs)
- [ ] ~~Maven Central/GitHub, npm/GitHub, PyPI/TestPyPI, plugin portal and Docker publishing modules~~
  - [x] GitHub Packages (Maven, npm) and GHCR, verified on real runners
  - [x] npmjs with trusted publishing and provenance, verified by gha-gen's own releases (from 1.0.2)
  - [ ] Maven Central, PyPI/TestPyPI and Docker Hub: generated, not yet run against the registries
  - [ ] Gradle plugin portal
- [ ] ~~OIDC and per-destination policies, exact released revision/version propagation~~
  - [x] Released version propagation: publications run from the release tag and derive the version from it
  - [ ] OIDC (npm provenance, PyPI trusted publishing) verified against the registries; per-destination policies

## M7 — Docs and reporting
- [x] Generic site generation and optional GitHub Pages deployment
- [ ] Artifacts and summary; coverage and test report collection
  - [x] Artifact uploads, simple per-task job summaries, Python coverage report and custom artifact paths
  - [x] Aggregate job- and task-level digest in the CI gate summary
  - [x] Per-task JUnit collection (Gradle, pytest) uploaded with the task reports; test counts in the gate digest
  - [ ] Coverage collectors; JUnit for npm and custom tasks
- [ ] Incremental live checks, historical trends, rich diagnostics, release metadata
- [ ] Specialized LaTeX validation and PDF/source packaging
  - [x] Explicit document variants; existing Make/custom validation and packaging commands; PDF artifacts
  - [x] Native page limits for latexmk documents (from the TeX log)
  - [ ] Word/character limit and bibliography validators, standard source packaging

## M8 — Lifecycle
- [x] Generate/diff/check with managed-file ownership, conflicts and obsolete-file removal
- [x] Plan/explain/graph/inspect/init CLI
  - [x] YAML by default: `init`, `plan`/`inspect` output and the managed-file lock (JSON locks migrate)
  - [x] Mermaid graph with logical/physical presets and stage, workflow, job, step and action levels
  - [x] Local explorer UI: interactive graph, what-if configuration edits, save and regenerate
  - [x] Explorer compares execution strategies, shows parallel waves and matrix cells, and offers unset keys with their defaults
- [ ] Action catalog and pinned overrides; automatic update and migration tooling
  - [x] Central version catalog and explicit ref overrides
  - [x] SHA-pinned catalog with release-tag comments; maintainer script verifies tag-to-SHA pins and refreshes action metadata
  - [x] Automated catalog update PRs (Renovate custom managers; snapshot refresh and regeneration stay manual)
  - [ ] Update/import/migrate commands
- [x] Versioned public API, documentation, examples and schemas

## M9 — Reference project adoption
- [x] Representative fixtures based on observed conventions, provenance documented
- [x] Unit, integration, structural, security and deterministic golden tests
- [x] Local workflow simulator; behavioural tests of every reference workflow on pushes and pull requests and of failure, gating, dispatch and release scenarios
- [ ] Actual GitHub runner acceptance, real repo migrations and cost comparison
  - [x] Acceptance runs of the `acceptance.yaml` example (Gradle, uv, npm, LaTeX; Ubuntu, Windows, macOS) in a scratch repository: success, per-task failure reporting, change dispatch and timestamp release; per-task JUnit counts (Gradle, pytest on Ubuntu and Windows) and a latexmk page limit
  - [ ] Migrations of the reference repositories and cost comparison

## M10 — Further ecosystems
- [ ] kt-mpp metadata adapter, Java/Maven, Rust/Cargo, Go, C/C++, Docker, additional profiles
- [ ] Weighted scheduling and cross-repository updates via Renovate

## M11 — Adoption feedback (acceptance repository review, December 2026)
- [x] Bot-maintainable action pins: keep `@<sha> # <tag>` (Renovate-native; tag refs would leave stale SHA comments and fail zizmor), and let generate/check keep action refs that bots updated in generated workflows
- [x] Generated Renovate configuration, enabled by default, tracking generated workflow pins and configuration pins
- [x] Runner labels such as `ubuntu-latest` accepted in configuration and resolved to concrete images (`ubuntu-24.04`) at generation time
- [x] Runtime version sets resolved at generation time against a versioned catalog: exact versions, all majors from X, all minors from X.Y, all LTS from X; open ranges default to the latest version in range
- [x] Known-to-fail OS/runtime combinations: run them, expect failure, and report (without blocking) when they start passing
- [x] Readable workflows
  - [x] Multi-line scripts emitted as managed files under `.github/scripts`, shared where identical or parameterised
  - [x] ~~Descriptive job and step names; automatic groups identified by shared task id prefix and runner~~ (superseded by stage-first naming)
- [ ] Timeout estimation
  - [x] Per-job `execution.timeouts`; `gha-gen timeouts` estimates them from past successful runs
  - [ ] Estimation from local timing
- [x] Release to GitHub releases (minimal by default, configurable assets), GitHub Packages, PyPI, npm, Docker Hub, Maven Central and other registries, configured in `gha.config.yaml` (simulated and linted; not yet run against real registries)
- [x] Managed semantic-release configuration (changelog, commit-based version bumps; modelled on gciatto/kt-math): create the GitHub release first, then publish to each destination in parallel workflows ~~with failure issues and manual retry~~
  - [x] Publication workflows called by the CI workflow (reusable workflows): parallel destinations, a red run until all publish, retry by re-running failed jobs or dispatching with a tag, one deployment per destination environment, release summary with every destination's result (simulated and linted)
  - [x] Checked on real runners (`gha-gen-acceptance-generic`): GHCR and a command destination in parallel, a failed destination failing the run and the summary, "Re-run failed jobs" re-running only that destination with the release's tag, deployments recorded per environment (with the branch as their ref)
- [ ] Acceptance coverage of every built-in profile and option, in one scratch repository per profile (`pslab-foundry/gha-gen-acceptance-<profile>`) plus the multi-ecosystem `gha-gen-acceptance`
  - [x] `gha-gen-acceptance`: one component per ecosystem on Ubuntu, Windows and macOS, the expected Python 3.13 failure, timestamp release
  - [x] Kotlin: kotlin-jvm (LTS set on Ubuntu and Windows), kotlin-mpp (direct backend, Kotlin/JS on two Node versions, compact allocation), kotlin-mpp-native (Linux, Windows and macOS Native, Java 11 through toolchains), gradle-plugin (TestKit, lint task, parallel allocation)
  - [x] Python and Node: python-uv (open version set, known Windows 3.15 failure), typescript-npm (LTS set), node-npm (three OSes, docs build, change detection skipping a docs-only push)
  - [x] LaTeX: latex-paper (latexmk variants, page limits, timestamp release), latex-presentation (DanySK discovery), latex-proposal (Make with preprocessing)
  - [x] Delivery: managed semantic-release with changelog and assets, publication to GitHub Packages (Maven, npm) and GHCR, a custom command destination, failure issue and manual retry
  - [ ] Merge queue, Pages deployment and TestPyPI publication on real runners
  - [ ] Timeouts estimated from run history of the acceptance repositories

- [x] Job matrices as an option (`execution.strategy: matrix`): jobs that differ only in task, runner and runtime version fold into one `strategy.matrix` job; differing cells (coverage, expected failures) stay separate; `by-runtime` remains the default
- [x] Regeneration keeps user edits of generated files
  - [x] Three-way merge of the previous generated output (kept in the lock), the edited file and the new output: action versions, commands, added steps and jobs survive
  - [x] Conflicts ask whether to overwrite or cancel; non-interactive runs fail unless `--overwrite` is given
- [ ] Stage-first naming: tasks carry stage, component, platform and variant; one convention for task ids (`test.windows.py3.15`), job ids (`test-windows`), job names (`Test · Windows 2025 · Python 3.13–3.15`), step names relative to their job, matrix keys, the gate summary (one grid per stage) and `graph` (one cluster per stage)
  - [x] Generated, simulated and linted; old id patterns answered with the closest current id
  - [x] Checked on real runners: every acceptance repository regenerated with 1.0.0 and green
- [ ] Every branch push validated, only fork pull requests validated by their own run (`pullRequests: external`, default; `all` keeps validating every pull request); team pull request runs skip validation behind a `Gate · on push` gate; outdated runs of pull requests and non-stable branches are cancelled
  - [x] Generated, simulated and linted
  - [x] Checked on real runners: the push run validates the branch behind `Gate`, the team pull request run skips validation behind `Gate · on push`
  - [ ] A ruleset requiring `Gate` on a public acceptance repository (private repositories on this plan offer no rulesets)
- [ ] Secrets setup (`gha-gen secrets`)
  - [x] Report the secrets the workflows reference that are missing from the repository, organization and job environments; `--stub` writes them to an env file (default `.env`, `--file`) without touching existing values
  - [ ] `--set` uploads the missing ones through `gh secret set` via stdin (verified with a stubbed `gh` only)

## Prototype acceptance
- [x] Build/test and package locally; verify a fresh checkout can run the packaged CLI
- [x] No changes to remote repositories; Git history included in ZIP
- [x] README and documentation describe only implemented behavior and its limitations

## Verification status

- [x] `npm ci` from the registry lock; `npm test` passes (unit, integration, lint, contract, round-trip, schema and simulator tests).
- [x] actionlint (with shellcheck) and zizmor accept every generated reference workflow.
- [x] All catalog action references exist on GitHub, are pinned to the SHA of their release tag, and every generated `with:` input is declared by the pinned action.
- [x] `npm pack` installs into an empty project; the installed CLI generates from YAML and the public API works.
- [x] Timestamp-release script under the simulator on bash ≥ 4, locally and in CI.
- [x] Execute hosted workflows on Linux, Windows and macOS for one small project per ecosystem (Gradle via the DanySK action, uv/Poe, npm, latexmk).
- [x] ~~Hosted runs of Kotlin Multiplatform/JS/Native, legacy JVM, semantic-release, Pages and DanySK LaTeX discovery.~~ Done by the per-profile acceptance repositories, except Pages.
- [ ] Hosted Pages deployment.
- [ ] Measure runner-minutes and makespan against the original CI pipelines.

## Review findings (open)

- ~~Branch pushes with an open same-repository pull request validate twice (push and pull_request) unless `branches.push` is restricted.~~ Fixed: pushes trigger only stable and release branches by default. Tag pushes never trigger validation.
- ~~Validation jobs have no default time budget (`execution.timeoutMinutes` is opt-in).~~ Fixed: 60 minutes by default, 30 with job matrices.
- The simulator models GitHub semantics only as far as documented in `docs/development.md`; real-runner acceptance remains necessary.
