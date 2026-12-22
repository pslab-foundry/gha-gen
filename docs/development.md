# Development

Node.js 22+ and npm are required. The compiler uses TypeScript 5.8, strict checking, ESM and Node's built-in test runner. The only runtime dependency is `yaml`, used to read YAML configuration and emit workflows.

```sh
npm ci
npm run lint            # ESLint (typescript-eslint strict, sonarjs, style); any warning fails
npm run format          # fix what ESLint can, formatting included
npm run bugfind         # tsc type-check with the strictest flags
npm test
npm run test:coverage   # c8 coverage of src/, child processes included, in coverage/
npm run test:e2e        # the explorer in Chrome (playwright-core; needs Chrome and network access for Mermaid)
npm run static-checks   # lint and bugfind
npm run install-hooks   # local Git hooks (npm ci installs them too); uninstall-hooks removes them
npm run generate
npm run check
npm pack
```

`npm test` builds JavaScript and declarations into `dist/` (`tsconfig.build.json`) and runs the tests under `test/`. `tsconfig.json` holds the compiler flags (`exactOptionalPropertyTypes`, `noPropertyAccessFromIndexSignature`, `noUncheckedIndexedAccess` and the like). `eslint.config.js` lists the rules turned off, each with its reason. The public package entry point is `dist/api/index.js`; the CLI is `dist/cli.js`. Build output and node_modules are not tracked. The repository's validation workflow is generated using its own Node profile and tests every supported Node LTS line from 22 up (`lts>=22`, gha-gen's `engines` minimum) on Ubuntu, Windows and macOS. Its managed semantic-release releases every eligible push to `master` and publishes the package to npm with trusted publishing (`.github/workflows/publish-npmjs.yml`, trusted for the calling `ci.yml` in the `npmjs` environment) and to GitHub Packages (`.github/workflows/publish-github-npm.yml`).

## Contribution conventions

Use conventional commits and test-driven development. Add test specifications in separate `test:` commits before implementing the feature or fix. Keep completed feature sequences green. Keep public models and contracts under `src/api` and implementations under `src/internal`. Prefer deterministic, dependency-light solutions and small cohesive modules. Never add real secret values to tests or examples.

## Verification

`npm test` runs four layers of checks:

- **Unit and integration tests** for the model, planner, compiler, ecosystems, delivery jobs, reconciliation and CLI, plus a reviewed golden workflow (`test/golden/`).
- **Static workflow checks** (`test/workflow-lint.test.mjs`): every example and the self-hosted configuration is rendered and checked with actionlint (which runs shellcheck on `run:` scripts when shellcheck is installed) and zizmor. Each linter is taken from PATH or run at a pinned version through `uvx`; without either, the test is skipped locally and fails when `CI` is set. Steps using catalog actions are checked against a snapshot of each action's declared inputs (`test/fixtures/action-metadata.json`).
- **Round trips**: generated YAML is parsed back with YAML 1.1 and 1.2 parsers and must equal the compiled model.
- **Behavioural simulation** (`test/behaviour.test.mjs`): generated workflows run in a local GitHub Actions simulator (`test/support/simulator.mjs`). The simulator evaluates expressions and job/step conditions, schedules jobs by `needs`, runs `run:` steps with bash in scratch workspaces against stubbed tools on PATH, propagates outputs, environment files, summaries and artifacts, and emulates catalog actions. It runs jobs sequentially on the local machine; a matrix job runs once per `include` cell, fails when any cell fails and, with `fail-fast`, cancels the later cells. It does not model services, containers, other cancellation or concurrency, and only logs `sudo`; unsupported features and unknown actions fail. The timestamp-release script needs bash 4 or later, so that scenario is skipped on stock macOS bash.

## Maintaining the action catalog

Catalog actions are pinned to commit SHAs in `src/internal/compiler/catalog.ts`, each recorded with its release tag. After changing a pin:

```sh
npm run build
GITHUB_TOKEN=$(gh auth token) node scripts/refresh-action-metadata.mjs
npm test
```

The script fails if a recorded tag no longer resolves to its pinned SHA, and refreshes the input snapshot used by the contract test. Regenerate the self-hosted workflow with `npm run generate`.

Renovate opens grouped "action catalog" pull requests for new release tags, updating tag and SHA together through custom regex managers in the `renovate` setting of `gha.config.yaml`, generated into `.github/renovate.json5` (also covering SHA-pinned `uses:` with a `# tag` comment in `gha.config.yaml`). Other managers there keep the runner images (`runnerImages`) and the latest release of each runtime line (`latestReleases`) current, each within its line. Those pull requests fail CI until a maintainer runs the commands above on the branch: the contract snapshot is keyed by SHA, and the self-hosted workflow must be regenerated. `test/renovate.test.mjs` checks that every catalog pin, image and release is matched.

Optional external checks of the current configuration:

```sh
node dist/cli.js validate --actionlint --zizmor
node dist/cli.js --config examples/kt-math.yaml explain
```

## Git hooks

`scripts/githooks.mjs` installs local hooks into `.git/hooks/`, where they are never tracked. `npm ci` and `npm install` install them all through npm's `prepare` script, except in CI. `npm run install-hooks [-- HOOK...]` and `npm run uninstall-hooks [-- HOOK...]` add or remove them by name. Hooks this script did not install are never overwritten. In this repository the hooks are required: do not skip them with `--no-verify`.

| Hook | Runs on | Blocks when |
| --- | --- | --- |
| `pre-commit` | every `git commit` | `npm run static-checks` (lint and bugfind) fails |
| `conventional-commits` | every commit message | the subject is not `<type>[(scope)][!]: <description>` |
| `no-ai-signature` | every commit message | it has an AI-assistant trailer or a "Generated with" footer |
| `pre-push` | every `git push` | static checks or tests fail |

The two message checks share `.git/hooks/commit-msg`, one tagged line each. Merge, revert and autosquash subjects written by Git are accepted.
