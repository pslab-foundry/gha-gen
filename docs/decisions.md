# Architecture decisions

| Decision | Rationale |
|---|---|
| Standalone TypeScript CLI and API | Node is already used by semantic-release; generation is independent of project build health. |
| Logical/physical separation | Compatibility requirements are independent of runner allocations. |
| Ecosystem adapters | Gradle, uv, npm and LaTeX contribute tasks through one contract. |
| Conservative grouping | Preserve logical dependencies, privileges and setup isolation; do not make unsupported cost assumptions. |
| DanySK Gradle backend | Reuse wrapper validation, setup and caching; one composite per compatible job with scoped retries. |
| uv and Poe | Preserve locked Python project conventions and isolate interpreters. |
| Independent release strategies | External semantic-release for software; timestamp releases for documents and other artifacts. |
| Generated files committed to Git | Reviewability, deterministic regeneration and no generator bootstrap on every consumer workflow. |
| Explicit ownership | Hash-guarded reconciliation rather than blind replacement or reverse-engineering arbitrary YAML. |
| Stable validation gate | Required checks continue to report with internal change detection. |
| Read-only validation and isolated delivery | Keep privileged publication outside PR execution. |
| YAML or JSON configuration and typed extension API | YAML for readable, commented configuration (strict 1.2 core schema via the `yaml` package); JSON for tooling; programmatic extension. |
| Action catalog and overrides | Centralize references without hardcoding them into every module; SHA-pinned by default with release-tag comments. |
| Runtime dependency minimization | Use Node standard library and existing CI actions; the only runtime dependency is the dependency-free `yaml` package, which parses configuration and emits workflows. |
