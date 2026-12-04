# Development

Node.js 22+ and npm are required. The compiler uses TypeScript 5.8, strict checking, ESM and Node's built-in test runner. The only runtime dependency is `yaml`, used to read YAML configuration.

```sh
npm ci
npm test
npm run generate
npm run check
npm pack
```

`npm test` builds JavaScript and declarations into `dist/` and runs the tests under `test/`. The public package entry point is `dist/api/index.js`; the CLI is `dist/cli.js`. Build output and node_modules are not tracked. The repository's validation workflow is generated using its own Node profile and tests Node 22/24 on Ubuntu. A package can be published after the npm scope and publisher permissions are configured.

## Contribution conventions

Use conventional commits and test-driven development. Add test specifications in separate `test:` commits before implementing the feature or fix. Keep completed feature sequences green. Keep public models and contracts under `src/api` and implementations under `src/internal`. Prefer deterministic, dependency-light solutions and small cohesive modules. Never add real secret values to tests or examples.

## Verification

The test suite covers model and graph validation, deterministic YAML, logical allocation, four ecosystem families, legacy JVM mappings, simulated Gradle failure handling, release and Pages permissions, change selection, filesystem conflict/ownership behaviour, CLI integration and example compilation. A reviewed golden workflow ensures output format stability.

Optional external checks:

```sh
node dist/cli.js validate --actionlint --zizmor
node dist/cli.js --config examples/kt-math.json explain
```

The first command requires both executables on PATH. The prototype was locally built with Node 22.16.0 and TypeScript 5.8.3. Registry networking was unavailable in the build environment; exact-version development toolchains were supplied from locally installed packages. The lockfile pins registry package versions but does not contain fetched integrity metadata. A normal networked `npm ci` and the generated workflows still require verification. The local package can be packed and installed without runtime dependencies.

The local verification completed with 40 passing tests. All nine example configurations and the self-host configuration passed an independent YAML round-trip and JSON Schema check; 191 generated Bash fragments passed `bash -n`. The packed npm package installed into an empty project offline and both its CLI and exported API were exercised successfully. actionlint and zizmor were not installed; no hosted CI or publishing operation was executed.
