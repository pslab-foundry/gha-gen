# gha-gen implementation plan

Goal: a deterministic, language-independent CI/CD compiler for GitHub Actions, with configurable runner allocation and safe repository maintenance. Initial ecosystems: Kotlin/Gradle, Python/uv/Poe, Node/npm, LaTeX/Make. Reference conventions: kt-mpp, kt-math, 2p-kt, template-python-project-uv, recent collaborator paper repositories and template-horizon-ria-latex. See the architecture and reference fixtures added during development. This is a staged prototype, not a claim of production parity.

## M0 — Bootstrap
- [x] npm/TypeScript ESM, strict typing, public API separate from implementation, Node test runner
- [x] Conventional commits with separate red test and green implementation commits
- [ ] Reproducible dependencies, self-hosted CI, release and Renovate setup
  - [x] Exact development dependency versions and registry lock, generated self-CI and Renovate config
  - [ ] Registry-verified lock integrity and networked npm ci; automated npm publication of gha-gen

## M1 — Workflow model and emission
- [x] Typed GitHub Actions workflow/job/step model, structured expression handling
- [x] Deterministic YAML serialization; no YAML string templates
- [x] Validation of job references, cycles and step shapes; optional actionlint/zizmor

## M2 — Logical task graph and composition
- [x] Logical task/operation model with stable identities, dependencies, environments, trust, permissions
- [ ] Ecosystem modules and profiles, capability/requirement checks, custom extension API
  - [x] Built-in profile registry, generic tasks and programmatic ecosystem adapters
  - [ ] Capability-provider resolution, dependency/conflict declarations between independently selectable modules
- [x] Configuration validation, schema and multi-component repositories
- [ ] YAML input, TOML/Gradle/npm introspection, precedence and migrations
  - [x] JSON input, built-in defaults, explicit config and conservative profile hints
  - [ ] YAML reader, TOML/Gradle metadata parser, rich discovery and migration commands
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
- [ ] Compact/manual allocation and configurable fail-fast, separate reports per suite
  - [x] Compact strategy; within-job fail-fast; simple individual task outcome summaries
  - [ ] Explicit manual allocation, matrix-level cancellation, structured per-task report artifacts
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
  - [ ] Separate Git tag/SHA/document-version/custom versioning providers; multiple release artifacts
- [ ] Managed semantic-release configurations, destination-specific retries/recovery, structured release outputs
- [ ] Maven Central/GitHub, npm/GitHub, PyPI/TestPyPI, plugin portal and Docker publishing modules
- [ ] OIDC and per-destination policies, exact released revision/version propagation

## M7 — Docs and reporting
- [x] Generic site generation and optional GitHub Pages deployment
- [ ] Artifacts and summary; coverage and test report collection
  - [x] Artifact uploads, simple per-task job summaries, Python coverage report and custom artifact paths
  - [ ] Unified machine-readable JUnit/coverage collectors and aggregate CI digest
- [ ] Incremental live checks, historical trends, rich diagnostics, release metadata
- [ ] Specialized LaTeX validation and PDF/source packaging
  - [x] Explicit document variants; existing Make/custom validation and packaging commands; PDF artifacts
  - [ ] Native page/word/character limit and bibliography validators, standard source packaging

## M8 — Lifecycle
- [x] Generate/diff/check with managed-file ownership, conflicts and obsolete-file removal
- [x] Plan/explain/graph/inspect/init CLI
- [ ] Action catalog and pinned overrides; automatic update and migration tooling
  - [x] Central version catalog and explicit ref overrides
  - [ ] Automatically resolve verified SHA pins, refresh metadata, update/import/migrate commands
- [x] Versioned public API, documentation, examples and schemas

## M9 — Reference project adoption
- [x] Representative fixtures based on observed conventions, provenance documented
- [x] Unit, integration, structural, security and deterministic golden tests
- [ ] Actual GitHub runner acceptance, real repo migrations and cost comparison

## M10 — Further ecosystems
- [ ] kt-mpp metadata adapter, Java/Maven, Rust/Cargo, Go, C/C++, Docker, additional profiles
- [ ] Weighted scheduling and cross-repository updates via Renovate

## Prototype acceptance
- [x] Build/test and package locally; verify a fresh checkout can run the packaged CLI
- [x] No changes to remote repositories; Git history included in ZIP
- [x] README and documentation describe only implemented behavior and its limitations

## Prototype verification (v0.1.0)

- [x] 40 passing Node tests, including actual execution of a generated grouped Gradle Bash driver against a stub wrapper.
- [x] Nine reference/synthetic examples plus self-host configuration: independent YAML round-trip and outer JSON Schema validation for all ten.
- [x] Bash syntax validation of 191 generated command fragments.
- [x] npm pack and offline installation of the package into an empty npm project; installed CLI and public API smoke tests.
- [x] No production npm dependencies.
- [ ] Run actionlint and zizmor (executables absent locally).
- [ ] Execute actual hosted workflows (Linux/Windows/macOS), verify third-party action refs and test toolchain provisioning.
- [ ] Measure runner-minutes and makespan against the original CI pipelines.

Local toolchain: Node 22.16.0, TypeScript 5.8.3, @types/node 25.1.0. Registry DNS resolution failed, so the exact installed development packages were used for build/test. The registry lockfile contains pinned versions and URLs, not fetched integrity values. No remote repository or package was created or published.
