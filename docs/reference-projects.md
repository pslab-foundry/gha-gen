# Reference projects and examples

The JSON examples are illustrative configurations derived from inspected workflow conventions. They are executable inputs to the compiler, not copies of the original repositories or claims of complete migration. Validate task names, runner images, registry permissions and lockfiles in the actual repository before replacing its CI.

| Example | Source conventions | Scope |
|---|---|---|
| `kt-mpp.json` | [gciatto/kt-mpp](https://github.com/gciatto/kt-mpp) | Gradle plugin CI and external semantic-release |
| `kt-math.yaml` | [gciatto/kt-math](https://github.com/gciatto/kt-math) | JVM vendors, Java 8 compatibility, JS, host-specific Native, coverage, Pages and external publishing |
| `2p-kt.json` | [tuProlog/2p-kt](https://github.com/tuProlog/2p-kt) | Gradle, JS/JVM matrices, custom browser/Swing tests, internal change selection and docs |
| `python-uv.json` | [gciatto/template-python-project-uv](https://github.com/gciatto/template-python-project-uv) | uv, Poe, coverage, CPython 3.10–3.13, semantic-release |
| `latex-paper.json` | [DanySK/paper-2026-jss-coroutine-bdi](https://github.com/DanySK/paper-2026-jss-coroutine-bdi), [Mala1180/paper-2026-graph-of-thoughts](https://github.com/Mala1180/paper-2026-graph-of-thoughts) | Automatic document discovery and independent timestamp releases |
| `latex-proposal.json` | [gciatto/template-horizon-ria-latex](https://github.com/gciatto/template-horizon-ria-latex) | Make-based build/check, PDF and logs, package artifacts |
| `kotlin-toolchains.json` | [DanySK/multi-jvm-test-plugin](https://github.com/DanySK/multi-jvm-test-plugin) | Example explicit task mappings for grouped JVM suites |
| `node.json` | npm project conventions | Node compatibility and release |
| `acceptance.yaml` | Synthetic small repository | One component per ecosystem; used for acceptance runs on GitHub runners |
| `matrix.yaml` | Synthetic multi-ecosystem repository | Job-matrix allocation of Python, Node and JVM tests |
| `release-publishing.yaml` | Synthetic multi-ecosystem repository | Managed semantic-release with every publication destination type |
| `mixed.json` | Synthetic heterogeneous repository | Independent components, Gradle, uv, npm, document variants |

## Source references

- kt-mpp workflow observations: default-branch snapshot identified as `ef0aa4f57b07930e9a4a9163037feb7ecd60c281`, including `dispatcher.yml`, `build-and-deploy.yml` and `test-extensively.yml`.
- kt-math: snapshot identified as `301e18f306ecd7b09e8ee51df8681b7ec3665493`, including `dispatcher.yml`, `build-and-deploy.yml`, `test-extensively.yml`, `docs.yml` and `release.config.js`.
- 2p-kt: snapshot identified as `c15285116d437b3bc5af2718a72e38c6ff9a0305`, including `dispatcher.yml`, `build-and-deploy.yml`, `test-extensively.yml`, `docs.yml` and `release.config.js`.
- Python template: `main` branch, `pyproject.toml`, `check.yml`, `deploy.yml`, `init.yml` and `release.config.mjs`.
- Horizon template: snapshot identified as `6afa7ad272e6867dd90c3027ebde08c8ef911af8`, `Makefile` and `.github/workflows/build.yml`.
- LaTeX compilation backend: [DanySK/compile-latex-action at 1f9b8e056](https://github.com/DanySK/compile-latex-action/blob/1f9b8e056b9ae0999804816ecdd636990167aa0d/action.yml); composite orchestration [2.3.9](https://github.com/DanySK/compile-and-publish-all-latex/blob/2.3.9/action.yml).
- Gradle backend: [DanySK/build-check-deploy-gradle-action at 4.0.52](https://github.com/DanySK/build-check-deploy-gradle-action/blob/4.0.52/action.yml).

The original gciatto `paper-*` repositories were not accessible in the connected repository search; the paper examples are based on the accessible collaborators' workflows and the owner's other LaTeX templates. No manuscript contents are included. Snapshot identifiers above record observed search results; full repository snapshots are not bundled.

## Intentional differences

The examples preserve requested testing combinations but use different orchestration from the reference workflows: stable required gate, read-only validation, grouped toolchains where compatible, no automatic formatting commits, separate publication jobs and explicit credential mapping. Existing semantic-release files must be retained and adapted to the desired registry policy; npm lockfiles must exist. The Python example does not reproduce the original initial-commit dry run, repository-name-based TestPyPI selection, or one-shot template renaming. Configure the external release script or keep an independent initialisation workflow when those behaviours are required. The Horizon example packages on every validation run; its generated tag includes a run ID and is not the template's internal version. Gradle build dry-deployment, live CI summaries, automatic formatting, historical successful-test cache and exact docs-version propagation are not reproduced.

The kt-math regression verifies 30 logical compatibility checks (18 JVM + 3 legacy JVM + 6 JS + 3 Native). Without explicit vendor-aware toolchain tasks, Java matrix suites still use separate Gradle JVMs. The Python regression verifies 12 compatibility checks with three physical compatibility/static-check jobs. These are compiler-level counts, not measured execution results.
