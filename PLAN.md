# gha-gen implementation plan

Goal: a deterministic, language-independent CI/CD compiler for GitHub Actions, with configurable runner allocation and safe repository maintenance. Initial ecosystems: Kotlin/Gradle, Python/uv/Poe, Node/npm, LaTeX/Make. Reference conventions: kt-mpp, kt-math, 2p-kt, template-python-project-uv, recent collaborator paper repositories and template-horizon-ria-latex. See the architecture and reference fixtures added during development. This is a staged prototype, not a claim of production parity.

## M0 — Bootstrap
- [ ] npm/TypeScript ESM, strict typing, public API separate from implementation, Node test runner
- [ ] Conventional commits with separate red test and green implementation commits
- [ ] Reproducible dependencies, self-hosted CI, release and Renovate setup

## M1 — Workflow model and emission
- [ ] Typed GitHub Actions workflow/job/step model, structured expression handling
- [ ] Deterministic YAML serialization; no YAML string templates
- [ ] Validation of job references, cycles and step shapes; optional actionlint/zizmor

## M2 — Logical task graph and composition
- [ ] Logical task/operation model with stable identities, dependencies, environments, trust, permissions
- [ ] Ecosystem modules and profiles, capability/requirement checks, custom extension API
- [ ] Configuration validation, schema and multi-component repositories
- [ ] YAML input, TOML/Gradle/npm introspection, precedence and migrations
- [ ] Shared dispatcher, explicit event policy, stable required check, conservative change detection and merge queue

## M3 — Ecosystem backends
- [ ] Gradle: DanySK default, direct Gradle alternative, lint, JVM compatibility, custom tasks
- [ ] Python: setup-uv, locked sync, Poe checks/tests/coverage, multiple isolated interpreters
- [ ] Node: setup-node, npm ci, build/test scripts; self-host generator CI
- [ ] LaTeX: Make, latexmk and DanySK compilation, explicit roots/variants, custom preprocessing/checks
- [ ] Optional template initialization; no implicit changes to existing project files

## M4 — Execution optimisation
- [ ] Parallel and grouped-by-runtime allocation; keep logical coverage and dependency/permission boundaries
- [ ] Compact/manual allocation and configurable fail-fast, separate reports per suite
- [ ] Gradle multi-JVM plugin adapter with explicit task/toolchain mapping; vendor-specific availability checks
- [ ] Node/Python toolchain switching and environment isolation
- [ ] Weighted cost/makespan optimizer, history-based estimates, resource and duration budgets

## M5 — Advanced testing
- [ ] Kotlin/JS compatibility and host-aware Kotlin/Native tests
- [ ] Legacy JVM compatibility, vendor matrices, E2E and custom setup commands
- [ ] Test-result memoization with trustworthy full fingerprints and fine-grained records

## M6 — Release and publication
- [ ] External semantic-release integration, isolated privileges, explicit secrets and branch gating
- [ ] Timestamp/Git revision release strategies, immutable document releases and artifact reuse
- [ ] Managed semantic-release configurations, destination-specific retries/recovery, structured release outputs
- [ ] Maven Central/GitHub, npm/GitHub, PyPI/TestPyPI, plugin portal and Docker publishing modules
- [ ] OIDC and per-destination policies, exact released revision/version propagation

## M7 — Docs and reporting
- [ ] Generic site generation and optional GitHub Pages deployment
- [ ] Artifacts and summary; coverage and test report collection
- [ ] Incremental live checks, historical trends, rich diagnostics, release metadata
- [ ] Specialized LaTeX validation and PDF/source packaging

## M8 — Lifecycle
- [ ] Generate/diff/check with managed-file ownership, conflicts and obsolete-file removal
- [ ] Plan/explain/graph/inspect/init CLI
- [ ] Action catalog and pinned overrides; automatic update and migration tooling
- [ ] Versioned public API, documentation, examples and schemas

## M9 — Reference project adoption
- [ ] Representative fixtures based on observed conventions, provenance documented
- [ ] Unit, integration, structural, security and deterministic golden tests
- [ ] Actual GitHub runner acceptance, real repo migrations and cost comparison

## M10 — Further ecosystems
- [ ] kt-mpp metadata adapter, Java/Maven, Rust/Cargo, Go, C/C++, Docker, additional profiles
- [ ] Weighted scheduling and cross-repository updates via Renovate

## Prototype acceptance
- [ ] Build/test and package locally; verify a fresh checkout can run the packaged CLI
- [ ] No changes to remote repositories; Git history included in ZIP
- [ ] README and documentation describe only implemented behavior and its limitations
