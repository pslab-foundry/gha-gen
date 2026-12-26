# Configuration reference

The configuration (`gha.config.yaml`, `gha.config.yml` or `gha.config.json`) is a trusted repository file. Commands, action references and environment values are explicit inputs to generated CI. Unknown fields in built-in profiles are errors. The schema version is `1`; the JSON Schema covers the outer configuration structure, and the compiler validates built-in option contents.

## YAML and JSON

Both formats describe the same structure; examples in this reference use JSON syntax. YAML files are read with the YAML 1.2 core schema: `yes`, `no`, `on` and `off` are plain strings, custom tags and multiple documents are rejected, keys must be unique and anchors/aliases are bounded. Quote version numbers: unquoted `3.10` is the number 3.1, `21` is a number, and the compiler rejects numbers where it expects strings.

```yaml
schemaVersion: 1
profile: python-uv
options:
  versions: ['3.11', '3.12', '3.13', '3.14']
```

## Repository-level fields

| Field | Type / default | Behaviour |
|---|---|---|
| `schemaVersion` | `1`, required | Configuration format |
| `name` | string, `CI/CD` | Workflow display name |
| `profile` | string | Single component profile; implicit component ID `project` |
| `options` | object | Profile-specific options |
| `components` | object | Alternative to `profile`/`options`; map component IDs to `{profile,path,options,needs}` |
| `components.<id>.needs` | component IDs, `[]` | Components whose Build jobs every job of this one waits for, e.g. end-to-end tests that need the library to compile (`needs: [lib]`). Applies whatever `execution.buildFirst` says |
| `execution.strategy` | `by-runtime` | `parallel`, `by-runtime`, `compact`, `matrix` |
| `execution.buildFirst` | boolean, `true` | Run the Build stage first: the Test jobs of a component wait for its Build jobs, and the documentation build for all of them; they are skipped if one fails (the gate then fails). A component's failure does not hide the results of the others. `false` starts every validation job at once, trading runners for wall time |
| `execution.failFast` | boolean, `false` | Stop later suites in a grouped job after a failure, and let a failing matrix cell cancel the other cells (does not cancel independent jobs) |
| `execution.cancelSuperseded` | boolean, `true` | Cancel an in-progress run when a newer commit is pushed to the same pull request or non-stable branch; runs of stable and release branches always complete |
| `execution.groups` | map of job id to task id patterns, unset | Manual allocation: tasks matching a group's patterns (`*` is a wildcard; see `gha-gen explain` for task ids) run in one job with that id. They must share runner, setup, backend options, permissions and dependencies; unmatched patterns, overlaps and privileged tasks are errors. Other tasks follow `strategy` |
| `execution.expectedFailures` | task id patterns, unset | Known-to-fail combinations, e.g. `["py.test.windows.py3.13"]` (`*` is a wildcard). Matching tasks still run, with `continue-on-error`, and never fail their job or the gate. Their report says `expected-failure`; if one passes it says `unexpected-pass` and the job logs a warning annotation, so you can remove the pattern. Grouped Gradle suites run them once, without retries. Patterns matching no task are errors; a pattern written for the ids of gha-gen 0.2 and earlier is answered with the current id it most resembles |
| `execution.timeouts` | map of job id pattern to minutes, unset | Per-job `timeout-minutes` (1–360) of any job, including `gate`, `release` and publications (`publish-<destination>`); later patterns win. `gha-gen timeouts` suggests values: for each job with at least 3 successful runs among the last 20 (`--runs N`) of `ci.yml`, half again its slowest duration, at least 5 minutes more. Runs are matched by job name, so renamed jobs need new history. Patterns matching no job are errors |
| `execution.timeoutMinutes` | integer 1–360, 60 (30 with `strategy: matrix`) | Time budget for every validation and documentation job (GitHub's own default is 360); matrix cells run one suite each, hence the smaller default. The other jobs have fixed budgets, which `execution.timeouts` overrides: 10 minutes for change detection, the gate and the release summary, 30 for releases gha-gen writes (`managed`, `timestamp`), the dry run and Pages, 120 for publications and for releases running the project's own command |
| `branches.stable` | array, `["master","main"]` | Exact branches eligible for delivery |
| `branches.push` | array, `["**"]` (with `pullRequests: all`: stable and release branches) | Branch globs whose pushes trigger the workflow (`*` within a segment, `**` across). Only stable and release branches release; stable and release branches must match. With `pullRequests: external` the list must include `**`, since pull requests from unlisted branches would otherwise go unvalidated |
| `scripts.width` | positive integer, `80` | Bash commands are moved to managed files under `.github/scripts/gha-gen` when they span several lines, or when their one line is longer than this width by more than a tenth (by default, longer than 88 characters). Commands with `${{ }}` expressions stay inline, since script files are not evaluated. A script is named after its job and step (`test-lib-ubuntu-check.sh`), or what an unnamed step runs, without environment assignments and flags (`test-browser-gradlew-solve-z3-js-browser-test.sh`); scripts of publication workflows start with the workflow (`publish-github-npm.sh`). `--script-width N` overrides it for one run of `diff`, `check` or `generate`; use the same value for both, or `check` reports drift |
| `scripts.always`, `scripts.never` | step name patterns (`*` wildcard), unset | Steps whose commands become scripts however short, or stay inline however long. Names are those the workflow shows, e.g. `Preprocess` or `* › Test`; a pattern must match some step. Commands with `${{ }}` expressions stay inline regardless |
| `retention.artifacts` | days, 1–90, `30` | How long GitHub keeps artifacts that set no `retentionDays`, and the documentation preview |
| `retention.reports` | days, 1–90, `7` | How long it keeps the task reports behind the gate's summary |
| `pullRequests` | `external` or `all`, `external` | Which pull requests their own run validates. `external`: only those from forks; a pull request from a branch of the repository is already validated by its branch push, so its run skips validation and its gate, named `Gate · on push` (never satisfying a required `Gate`), passes at once. `all`: every pull request, as GitHub runs them on the merge of the pull request into its base |
| `mergeQueue` | boolean, `false` | Include `merge_group` trigger (the workflow always runs on pull requests, manual dispatch and pushes to `branches.push`; tag pushes do not trigger it) |
| `scheduled` | cron string | Additional GitHub schedule trigger |
| `changes.ignore` | array | Opt-in ignored-only push classification; see below |
| `actions` | map | Override known action references, e.g. with a full commit SHA |
| `documentation` | object | Build a site; optionally deploy to Pages |
| `release` | object | Enable a release engine; absent means validation only |
| `renovate` | boolean or object, `true` | Generate `.github/renovate.json5`; see below |

A component `path` is relative to the repository root (`.` by default). Components have unique IDs and independent profile settings. Their built-in validation tasks are unconditional and read-only; the programmatic API can express inter-task dependencies. Paths used for working directories and TeX roots must use simple relative path names with no `..` segments. Artifact globs are relative to the component root.

```json
{
  "schemaVersion": 1,
  "components": {
    "core": {"profile": "kotlin-mpp", "path": "core"},
    "analysis": {"profile": "python-uv", "path": "analysis"},
    "web": {"profile": "typescript-npm", "path": "web"}
  },
  "execution": {"strategy": "compact"}
}
```

### Execution strategies

- `parallel`: allocate every logical task separately.
- `by-runtime`: consolidate tasks with equal runner, runtime family, backend, setup, permissions and prerequisites. This is the default.
- `compact`: relax the runtime-family constraint only. Other compatibility constraints still apply.
- `matrix`: one GitHub job matrix per kind of suite. Every task starts as its own job, as with `parallel`; jobs that differ only in their task id, runner and runtime version (Python, Node, Java version and vendor) become the cells of one job with `strategy.matrix.include`, so they run in parallel on separate runners. A cell that differs otherwise keeps its own job: for instance the coverage run of the first runner and version, or a declared expected failure. The matrix job's id leaves out what varies across its cells (`test-py`); its name and commands refer to `${{ matrix.* }}` values: `platform` (the display name, e.g. `Ubuntu 26.04`), `image` (the resolved runner image, used by `runs-on`), the runtime (`python`, `node`, `java` and `vendor`) and `task`. Cells do not cancel each other unless `failFast` is set. Multi-line commands that contain matrix values stay inline, since script files cannot evaluate expressions. `execution.groups` still allocates its tasks to ordinary jobs.

A job contains independent suites with identical prerequisites, always of one stage. No mode promises a specific number of runners for every project. Grouping does not turn a single-version Gradle action into a multi-JVM test automatically. `failFast: false` continues independent suites after a failure, but a failed prerequisite suppresses the remainder of that suite. All selected tasks must succeed for the validation gate to pass. Runs publish one summary per phase: the gate's for validation, and the release summary for delivery (part of the release job when there are no publications); validation jobs only log their results, and `gradle/actions/setup-gradle` steps get `add-job-summary: never` unless they set it. The gate's job summary shows the outcome, then one grid per stage, with component and platform as rows and variants as columns, and the result of every required job without tasks: each validation job uploads one JSON record per task (`{"task","result"}`) as a `gha-gen-reports-<job>` artifact (`gha-gen-reports-<task>` in matrix jobs, one per cell), kept for 7 days, and the gate merges them. JUnit XML files a task writes are stored next to its record (`<task>.junit/`), and each grid cell counts the passed test cases out of those run (`✅ 42/42`, `❌ 40/42`; skipped cases are left out). Gradle tasks collect `build/test-results` of the component; Python test and coverage runs set `PYTEST_ADDOPTS=--junitxml=.gha-gen-junit/<version>.xml`, which replaces any `PYTEST_ADDOPTS` of the environment. In grouped jobs, files are attributed by modification time, so results Gradle leaves up to date are not reported. npm, LaTeX and generic tasks report no test counts.

### Names and ids

Every validation task belongs to a **stage** (Build, Test, Docs, Release, Publish, in pipeline order) and is specialized by up to three more dimensions: the **component** (only in repositories with several), the **platform** (runner image, with the architecture only when a platform does not use its usual one, e.g. `Windows 11 (arm64)`), and the **variant** (a runtime such as `Python 3.14`, `Java 21`, `JS on Node 24` or `Native`, or a LaTeX document). **Build** compiles (test code included) and runs static checks: Gradle's build task and Python's static checks; it runs first (see `execution.buildFirst`). **Test** runs every suite, from unit to end-to-end tests and release simulations such as publication dry runs. Generic commands are Test unless their `stage` is `build`. Names state each dimension once, stage first, and leave out what never varies:

- **Job names** stand alone, since the pull request checks list shows them out of context: `Test · py · Windows 2025 · Python 3.12–3.13`. Consecutive release lines become a range, others a list (`JS on Node 22, 24`). A JVM vendor is named only when a workflow uses several (`Java 21 (Zulu)`). Deviations shared by the job's suites come last, in parentheses: `(coverage)`, `(expected to fail)`. A stage whose jobs all belong to one component leaves it out (`Build`).
- **Step names** are relative to their job. A job with one suite uses plain verbs (`Sync`, `Test`, `Report`); a job with several prefixes each suite's steps with what tells it apart (`3.13 › Test`, `3.15 (expected to fail) › Test`).
- **Job ids** are the shortest kebab-case form that tells jobs apart: stage, component and platform (`test-py-windows`), then the runtime kind or version only when needed (`test-ubuntu-java`, `test-ubuntu-py3-13`). The gate, documentation, Pages and release jobs are `gate`, `docs`, `pages` and `release`. `execution.timeouts` matches job ids.
- **Task ids** are dotted, in the same order: `build`, `test.windows.py3.15`, `jvm.test.ubuntu.java21-zulu` (the first JVM vendor is unqualified), `paper.build.main`. `execution.groups` and `execution.expectedFailures` match task ids; `gha-gen explain` lists them.

`gha-gen graph` draws one cluster per stage, each job labelled with what its cluster does not say.

## Fixed on purpose

Other constants of generated workflows are not configurable, because the workflows rely on them:

| Constant | Why |
|---|---|
| `persist-credentials: false`, `permissions` | Steps get no more access than they need |
| `shell: bash` | The scripts are Bash, on every OS |
| `fetch-depth: 0` of releases | semantic-release reads the whole history |
| `retries-on-failure: 1` of the Gradle action | The script retries each task on its own, `retryAttempts` times |
| Ubuntu for the change detection, gate, summary and Pages jobs | Their scripts need the Node, `gh` and Bash of GitHub's Ubuntu images |
| Release and publication jobs run one at a time and are never cancelled | A half-made release needs repair by hand |

## Runner labels

Runner options accept GitHub's floating labels. Generation resolves them to the image they currently select, so a generated workflow keeps its image until it is regenerated: `ubuntu-latest` → `ubuntu-26.04`, `windows-latest` → `windows-2025`, `macos-latest` → `macos-26` (arm64), `macos-latest-large` → `macos-26-large` (x64), `macos-latest-xlarge` → `macos-26-xlarge`. Concrete and self-hosted labels pass through unchanged. Other labels containing `latest` are rejected. Job ids and names keep the configured label. The mapping ships with gha-gen releases. actionlint releases may not know the newest images yet; declare them under `self-hosted-runner.labels` in `.github/actionlint.yaml`.

## Runtime version sets

`versions` of the Node and Python profiles and `java.versions` and `js.versions` of the Gradle profiles accept exact versions and sets. Sets are expanded when generating, against the supported (not end-of-life) release lines gha-gen knows:

| Entry | Meaning | Example (December 2026) |
|---|---|---|
| `"3.12"`, `"24"` | that exact version, as written | `3.12` |
| `">=22"`, `">=22.x"` | every supported major from 22 up to the latest | Node `22`, `24`, `26` |
| `">=3.13"`, `">=3.13.x"` | every supported minor from 3.13 up to the latest | Python `3.13`, `3.14`, `3.15` |
| `"lts>=17"` | every supported LTS line from 17 up to the latest | Java `17`, `21`, `25` |

Known lines: Node 22, 24, 26 (all LTS); Python 3.11–3.15 (no LTS, so `lts>=` is rejected); Java 8, 11, 17, 21, 25 (LTS) and 27. End-of-life lines below a bound are skipped. A set that matches no known line is an error. Entries combine in order without duplicates, and the first resulting version stays the baseline (e.g. for Python coverage). The release lines ship with gha-gen releases, so regenerate after upgrading gha-gen to pick up new lines.

Generated workflows ask for versions as configured, so each run uses a current release of them: Node `22` runs a `22.y.z`, Python `3.12` a `3.12.z`, and a full version such as `22.21.1` just that. Setup actions may pick the release the runner has preinstalled over a newer one of the same line; write a minimum in full if something needs it.

## Gradle profiles

`kotlin-jvm`, `gradle-plugin`, `kotlin-mpp` and `kotlin-mpp-native` expect a checked-in Gradle wrapper. `kotlin-mpp-native` is a naming convenience: explicitly declare Native tests to activate them.

| Option | Default / format |
|---|---|
| `backend` | `danysk`; alternative `direct` (setup-java + setup-gradle + shell) |
| `runner` | `ubuntu-latest`, primary build/lint runner |
| `os` | `["ubuntu-latest","windows-latest","macos-latest"]`, compatibility runners |
| `cache` | `true`, dependency/toolchain cache setting |
| `retryAttempts` | `2`, DanySK backend only, total attempts per logical Gradle operation (1–5) |
| `tasks.build` | `["assemble"]` and the test code: `testClasses` for JVM/plugin profiles; `jvmTestClasses` for MPP, with `jsTestClasses` if `js` is set and the `<task>Binaries` of the `native` tests of `runner` |
| `tasks.check` | `["check"]`, leaving out (`-x`) the tests that Test jobs run |
| `tasks.lint` | `[]`; e.g. `["ktlintCheck","detektAll"]` |
| `tasks.test` | `["test"]` for JVM/plugin profiles; `["jvmTest"]` for MPP |
| `java.runtime` | `"21"`, primary Gradle JVM |
| `java.runtimeVendor` | `"temurin"` |
| `java.versions` | `["17","21","25"]`, strings |
| `java.vendors` | `["temurin"]` |
| `java.strategy` | `matrix` (Gradle runs on each requested JDK) or `toolchains` |
| `java.taskMap` | With `toolchains`: map `vendor:version` → Gradle task names, for suites not named by the convention below |
| `java.extra` | Additional explicit suites, described below |
| `js` | Optional `{os,versions,tasks,nodeProperty}` |
| `native` | Optional map runner label → list of Gradle test tasks |
| `setup` | Steps run in every Gradle job before its suites, e.g. tools or native libraries the tests need; same format as the generic profile |
| `artifacts` | Artifacts from primary build; see common artifact settings |

Build, check and lint lists can be empty, provided some logical validation remains. They form the Build stage, which the test jobs wait for. Gradle's `check` runs verification tasks (detekt, ktlint, `validatePlugins`, …) and every test the host can, so by default Build excludes the tests that Test jobs run, and still runs those of targets without a Test job. With `js`, this expects the target to have a `nodejs()` environment (`jsNodeTest`). Lists you set run exactly as written: `tasks.check: [check]` also runs the tests in Build. The default backend emits one DanySK composite action per compatible physical job. It uses the action's wrapper validation, Java setup and caches. A generated Bash driver applies retries per suite and reports each suite outcome; the enclosing composite is configured for one attempt, avoiding repetition of an entire consolidated group. Publication is never retried automatically by this driver.

### Multi-JVM testing

In `matrix` mode, Gradle itself runs on each tested JDK, so every JDK needs a job of its own on every OS: three JDKs on three OSes make nine jobs. In `toolchains` mode, Gradle runs on `java.runtime` and its test tasks run on the other JDKs, so one job per OS (with `execution.strategy: compact`) covers them all. It is the recommended layout for projects that support several JDKs:

```yaml
execution: {strategy: compact}
options:
  java: {strategy: toolchains, versions: ['lts>=17']}
```

The project provides the tasks. By convention, those of `tasks.test` run on `java.runtime` (`test`, or `jvmTest` for MPP), and `<task>Jdk<version>` on every other version (`testJdk17`). For Kotlin/JVM, in `build.gradle.kts`:

```kotlin
// Classes for the oldest JDK tested.
kotlin { compilerOptions { jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17 } }
tasks.withType<JavaCompile>().configureEach { options.release = 17 }

// `test` runs on the JDK that runs Gradle; these on further ones, which Gradle downloads.
listOf(17, 25).forEach { jdk ->
    tasks.register<Test>("testJdk$jdk") {
        testClassesDirs = sourceSets.test.get().output.classesDirs
        classpath = sourceSets.test.get().runtimeClasspath
        useJUnitPlatform()
        javaLauncher = javaToolchains.launcherFor { languageVersion = JavaLanguageVersion.of(jdk) }
    }
}
```

and, for the downloads, in `settings.gradle.kts`:

```kotlin
plugins { id("org.gradle.toolchains.foojay-resolver-convention") version "1.0.0" }
```

`taskMap` names other tasks, such as those of DanySK's multi-jvm-test-plugin: `{"temurin:17": ["testWithJvm17"]}`. With several `vendors`, the convention covers the first one only; map every pair of the others. The compiler does not install plugins or verify that Gradle actually executes a test task rather than skipping it. Make missing toolchains or unexpected skipped tests fail in your Gradle build if required for compatibility guarantees.

Additional suites separate test runtime labels from the Gradle runtime, e.g.:

```json
{
  "java": {
    "versions": ["17", "21", "25"],
    "extra": [{"version": "8", "vendor": "zulu", "runtime": "17", "tasks": ["jvmTest"], "properties": {"testJvmVersion": "8"}}]
  }
}
```

This emits `./gradlew jvmTest --parallel --continue -PtestJvmVersion=8` on a Java 17 Gradle runtime for each OS. The project must interpret the property and provision the requested testing JVM. `runtimeVendor` can override the Gradle runtime vendor for each extra suite. The suite label alone does not establish a vendor or version guarantee.

### JS and Native

```json
{
  "js": {"versions": ["latest-22", "latest-24"], "tasks": ["jsTest", "jsUsageTest"], "nodeProperty": "nodeVersion"},
  "native": {
    "ubuntu-latest": ["linuxX64Test"],
    "windows-latest": ["mingwX64Test"],
    "macos-latest": ["macosArm64Test", "iosSimulatorArm64Test"]
  }
}
```

`js.os` defaults to the Gradle `os` list; Node versions default to `22` and `24` and accept the version sets above (`lts>=22`), tasks default to `jsTest`, and `nodeProperty` to `nodeVersion`. JS suites pass `-P<nodeProperty>=<nodePropertyValue>`, where `nodePropertyValue` is a template, `{version}` by default; kt-mpp, for instance, wants `{version}-latest`. The project must implement that convention. Native targets are explicit so that Apple-specific tests are scheduled on appropriate hosts. Validate CPU architecture and SDK availability yourself. Use qualified Gradle tasks such as `:core:test` where needed.

## Python (`python-uv`)

Requires `pyproject.toml`, `uv.lock`, Poe and the selected project task aliases. The profile uses `astral-sh/setup-uv` once per grouped job with its dependency cache and executes `uv sync --locked --python VERSION`. It sets `UV_PROJECT_ENVIRONMENT=.venv-ci-VERSION` and `UV_PYTHON=VERSION` (which the `uv run` that Poe starts for each task follows, rather than `.python-version`), followed by `uv run --locked --python VERSION poe ALIAS`. All interpreter versions are strings. Lock generation remains the project's responsibility.

| Option | Default |
|---|---|
| `os` | Linux, Windows, macOS runner labels as in Gradle |
| `versions` | `["3.11","3.12","3.13","3.14"]` |
| `checkTask` | `static-checks` |
| `testTask` | `test` |
| `coverage` | `true` |
| `coverageTask` | `coverage` |
| `coverageReportTask` | `coverage-report` |
| `coverageHtmlTask` | `coverage-html` |
| `coveragePath` | `htmlcov` |
| `artifacts` | Additional artifacts on the primary interpreter/OS |

The primary interpreter is the first configured version, on the first Ubuntu runner (or the first runner if no Ubuntu runner is configured). Static checks use that interpreter. Coverage replaces its ordinary test, so the coverage alias must execute the full test suite. For XML or JUnit reports, define suitable Poe aliases or have the project generate report files and declare artifacts. `requires-python` is not automatically parsed; choose versions explicitly and keep them compatible with your project and lockfile.

## Node (`typescript-npm`, `node-npm`)

Requires `package.json` and `package-lock.json`. `os` defaults to Linux/Windows/macOS, `versions` to `["22","24"]`, `scripts` to `["test"]`. Each version uses setup-node, `npm ci` and the selected `npm run SCRIPT` commands. Grouped suites reinstall dependencies, reusing the npm download cache. `setup` adds steps shared by all suites of a job, before them (for example tools the tests need). `artifacts` attaches to the first OS/version suite only. `build` lists scripts (for example `[lint, bugfind, build]`) run once, on Linux with the first version, in a build job that the tests wait for. `coverage` names a script run in place of `test` on that same cell: its Istanbul `json-summary` report (`coverageReport`, default `coverage`, holding `coverage-summary.json`, as written by c8, nyc, Jest or Vitest) goes to the job summary as a table, and the report directory is uploaded as an artifact. This profile does not activate merely because another ecosystem uses Node for semantic-release.

## LaTeX (`latex-paper`, `latex-presentation`, `latex-proposal`)

Built-in backends require Ubuntu. Options:

| Option | Meaning |
|---|---|
| `backend` | `latexmk` (paper/presentation default), `make` (proposal default), `danysk` (automatic discovery) |
| `runner` | `ubuntu-latest` |
| `apt` | Package list for native TeX/Make; defaults to latexmk, basic/recommended/extra LaTeX and fonts. The runner already has make |
| `setup` | Additional trusted setup steps |
| `preprocess` | Shell commands run before compilation; `{name, run}` names a command's step |
| `command` | Make backend's command, default `make ci` |
| `documents` | latexmk document list of `{id,root,macros,env,maxPages}`; default `main.tex`. `macros` maps TeX macro names to their definitions, made before the document is read. `env` sets environment variables for latexmk and the tools it runs; TeX macros cannot read them. `maxPages` fails the task when the page count in the TeX log exceeds it (the PDF is still uploaded) |
| `artifacts` | Custom artifacts for Make and DanySK backends |

`latexmk` builds each document or variant in a separate `build/ID` directory using `-pdf -file-line-error -halt-on-error -interaction=nonstopmode`, as `ID.pdf` (`-jobname`, when the source has another name). The output artifact is `COMPONENT_ID_DOCUMENT_ID_pdfs`. If a project requires shell escape, a different engine or elaborate preprocessing, use Make or the generic profile to express its existing build contract. The Make backend defaults to uploading `build/**/*.pdf` as `COMPONENT_ID_pdfs`. DanySK discovery first frees runner disk space (the action pulls a large TeX Live image) by removing the preinstalled Android SDK. It uses the repository root and stages only PDFs reported in the `LATEX_SUCCESSES` environment variable it sets into `build/gha-gen-pdfs`; the default artifact is `COMPONENT_ID_pdfs`. It does not invoke DanySK's all-in-one publishing action. Explicit roots and variant options are not accepted by the discovery backend.

```json
{
  "backend": "latexmk",
  "documents": [
    {"id": "anonymous", "root": "main.tex", "macros": {"anonymous": "true"}},
    {"id": "camera-ready", "root": "main.tex"}
  ]
}
```

The document interprets the macros, e.g. with `\providecommand{\anonymous}{false}` as its default (a later `\newcommand` would clash) and `\ifx` or `etoolbox`'s `\ifdefstring` to test it. Citation checks and other specialised validation belong in project commands. PDFs with the same name (e.g. `main.pdf` of two components) cannot be combined into one timestamp release: give the documents distinct ids.

## Generic profile and setup steps

The `generic` profile supports any ecosystem with a shell-based build contract:

```json
{
  "profile": "generic",
  "options": {
    "runner": "ubuntu-latest",
    "setup": [{"run": "sudo apt-get update && sudo apt-get install -y cmake", "shell": "bash"}],
    "commands": ["cmake -S . -B build", "cmake --build build", "ctest --test-dir build"],
    "artifacts": [{"name": "binary", "paths": ["build/my-program"]}]
  }
}
```

Supply `schemaVersion: 1` at repository level. A command is a string, whose step is named after it, or `{name, run}` (`{"name": "Browser tests", "run": "./gradlew jsBrowserTest"}`). `stage` is `test` (default) or `build`, for commands that compile or check rather than test. `setup` is a list of steps with exactly one of `run` or `uses`, plus optional `name`, `shell`, `working-directory`, `with` (action inputs) and `env` (strings). Shell commands in generated tasks use Bash, including on hosted Windows runners. Explicit secret expressions are prohibited in validation tasks. A trusted API extension can add other operations; extensions are not a security sandbox.

### Artifacts

`artifacts` accepts a list of `{name, paths, always?, retentionDays?}`. Names must be unique in the workflow; paths are component-relative forward-slash globs. Default retention is 30 days (1–90 supported). The default upload is required and fails if no files match. `always: true` requests a best-effort log/report upload even when the suite fails (missing files warn). Such uploads do not excuse failed validation. For Gradle's DanySK grouped backend, ordinary artifact upload occurs after the composite group; an `always` upload can preserve partial reports.

## Release

Absent `release`, nothing is published. Both providers wait for the `gate` job; only a push to configured exact branches is eligible. `manual: true` additionally permits a manual run on those branches. Pull requests, schedules and merge-queue events cannot publish. Release jobs are isolated, and concurrency prevents simultaneous release execution (GitHub's pending-run semantics still apply).

Release, dry-run and publication jobs restore no dependency cache by default: validation jobs, which run every dependency's code, write those caches. `setup-node`, `setup-uv` and `setup-gradle` steps in them, including those of `setup`, get the input that turns caching off, unless the step sets it itself.

### Managed semantic-release and publication

`managed: true` (with `provider: semantic-release`) lets gha-gen own the release configuration, so the project needs no `package.json` or semantic-release setup of its own:

```yaml
release:
  provider: semantic-release
  managed: true
  assets: [lib_jars]          # validated artifacts attached to the GitHub release; omit for a notes-only release
  changelog: true             # default: commit CHANGELOG.md with each release
  dryRun: true                # preview the next release on pushes to other branches; default false
  publish:
    maven-central: {type: gradle, component: lib, tasks: [publishAllPublicationsToMavenCentralRepository], secrets: {ORG_GRADLE_PROJECT_mavenCentralPassword: MAVEN_CENTRAL_PASSWORD}}
    npmjs: {type: npm, component: web}
    pypi: {type: pypi, component: py}
    dockerhub: {type: docker, image: docker.io/org/app, secrets: {username: DOCKERHUB_USERNAME, password: DOCKERHUB_TOKEN}}
```

`generate` writes `.releaserc.yaml`: Conventional Commits version bumps (`feat` minor, `fix`/`docs`/`revert` patch, `!` major), release notes, the changelog (committed by `@semantic-release/git` as `chore(release): X.Y.Z [skip ci]`; `changelog: false` skips it), the GitHub release with the downloaded `assets`, and plain version tags (`1.2.3`). After the gate, the release job runs a pinned semantic-release through `npx` on Node `^26.13`, the oldest it supports (`nodeVersion` overrides it) with `contents: write` only. It holds no registry secrets. When a release was made, the CI workflow calls one reusable workflow per destination, `.github/workflows/publish-<id>.yml`, with the new tag (`Publish · <id>` jobs). Destinations therefore publish in parallel and independently, in the same run: the run, and the commit's checks, succeed only when every destination has published. A last job, `Release summary`, writes the released version and each destination's result to the run summary. A pushed changelog commit must be allowed by branch protection (or set `changelog: false`). With `dryRun: true`, pushes to other branches run `Release · dry run` after the gate: semantic-release with `--dry-run`, treating the pushed branch as a release branch, logs the version and notes it would release without pushing or publishing anything. It needs `contents: write` all the same, since semantic-release checks that it could push.

Each publication workflow checks out the tag (`refs/tags/<tag>`, so only tags are published), sets the project version from it and publishes. It runs in the GitHub environment named after the destination, so every publication is recorded as a deployment of that environment, where you can also keep its secrets and add protection rules. Any destination accepts `url`, an https link to what it published, where `{tag}` stands for the released tag (e.g. `https://www.npmjs.com/package/web/v/{tag}`); the deployment then links to it. The Pages deployment links to the published site. Secrets a destination maps are passed by the CI workflow from repository or organization secrets; a secret of the same name in the destination's environment takes precedence. To retry a failed destination, use "Re-run failed jobs" on the run: only the failed publications run again, at the same tag, and the summary is rewritten. The summary also names the alternative, `gh workflow run publish-<id>.yml -f tag=<tag>`, which runs the workflow on its own and also republishes older releases.

| `type` | Options | Publishes |
|---|---|---|
| `npm` | `component` (npm profile), `registry` (`default` or `github`), `nodeVersion` (`24`), `secrets` | `npm ci`, `npm version <v>`, then `npm publish --provenance --access public` with trusted publishing (OIDC), or a token mapped as `secrets: {NODE_AUTH_TOKEN: NPM_TOKEN}`. `registry: github` publishes to GitHub Packages with the workflow token; the package name must be scoped by the repository owner |
| `pypi` | `component` (`python-uv`), `repository` (`pypi` or `testpypi`), `secrets` | `uv version <v>`, `uv build`, `uv publish` with trusted publishing, or `secrets: {UV_PUBLISH_TOKEN: PYPI_TOKEN}`. Register the workflow file and environment as a trusted publisher |
| `gradle` | `component` (Gradle profile), `tasks`, `registry`, `javaVersion` (`21`), `javaVendor` (`temurin`), `versionProperty` (`version`), `secrets` | `./gradlew -P<versionProperty>=<v> <tasks>` with `secrets` mapped to environment variables (e.g. `ORG_GRADLE_PROJECT_*` for Maven Central credentials and signing keys). `registry: github` adds `GITHUB_TOKEN` and `packages: write` for GitHub Packages. The build must honour that property: builds that compute their version with a plugin often read another one (e.g. `versionProperty: forceVersion`) |
| `docker` | `image` (`registry/namespace/name`), `context` (`.`), `file`, `secrets: {username, password}` | `docker build` tagged `<v>` and `latest`, labelled `org.opencontainers.image.source` with the repository URL (which lets the workflow token push a new GHCR package), `docker push --all-tags`. `ghcr.io` images without secrets use the workflow token with `packages: write` |
| `command` | `command`, `runner` (the release runner), `setup`, `secrets`, `permissions` (`contents`, `packages`, `id-token`, `attestations`: `true`) | Any other registry, or files built at the tag: the command runs with `TAG` and `VERSION` (the tag without a leading `v`) set and the workflow token as `GITHUB_TOKEN` and `GH_TOKEN`. `contents: true` lets it attach files to the GitHub release (`gh release upload "$TAG" …`); `runner` builds them on another host |

`gha-gen secrets` lists the secrets these workflows reference that are not set yet, and can upload them from an env file. Destination ids are lowercase letters, digits and hyphens. Every publication job has `contents: read`, plus the permissions in the table; the calling job grants the same. The npm, pypi and Gradle steps run in the component's directory.

### External semantic-release

```json
{
  "provider": "semantic-release",
  "toolchain": "uv",
  "secrets": {"PYPI_TOKEN": "PYPI_TOKEN"},
  "permissions": {"id-token": "write"}
}
```

The project must already have semantic-release in its locked npm dependencies and a release config that implements versioning, publication and asset handling. `provider` is `semantic-release`; `runner` defaults to Ubuntu; `branches` overrides `branches.stable`; `toolchain` is `node` (default), `uv` or `gradle`. The root `package.json` decides the Node version, which `setup-node` reads at each run from `volta.node`, `devEngines.runtime` or `engines.node`, in this order: declare there one that your semantic-release supports (semantic-release 26 needs 26.13 or newer), e.g. `"engines": {"node": "26.15"}`. If it declares none, `generate`, `diff` and `check` fail; they do not verify that the declared version is recent enough. A range as wide as `>=22` may select an older preinstalled Node, too: a package that supports such a range can keep it in `engines` and declare the version of its own tools in `devEngines`. `nodeVersion` overrides `package.json`. The default command is `npm ci && npx --no-install semantic-release`; `command` can override it. `setup` adds steps. `secrets` maps environment names to GitHub secret names, not values. `GITHUB_TOKEN` defaults to the workflow token and can be overridden by mapping it to a named secret. `permissions` supplements `contents: write` for publication needs. `id-token: write` enables requesting OIDC tokens, but trusted publisher configuration and registry integration are the project's responsibility.

With `uv`, the release job installs uv and syncs locked dependencies. With `gradle`, it sets up Node and invokes DanySK's composite with deployment enabled, cache disabled and a single attempt. `javaVersion` and `javaVendor` default to `21` and `temurin`; `gradleInputs` maps the action's supported credential inputs to GitHub secret names (Maven Central, signing, npm, GitHub token, Gradle Plugin Portal, custom-secret-0 through 4). Existing release configuration remains unchanged. This mode does not generate release metadata, recovery strategies or destination-specific policy.

### Timestamp release

```json
{"provider": "timestamp", "artifact": "project_pdfs", "branches": ["master"]}
```

Choose an artifact produced by a validation job, or a list of them (`"artifact": ["project_paper_pdfs", "project_slides_pdfs"]`). The isolated Ubuntu release job downloads them and creates a GitHub release tagged `YYYY.MM.DD-HH-MM-SS-RUN_ID`, using the run's UTC creation time. The tag targets the validated commit SHA. A rerun preserves an existing release only if its tag targets the same SHA; conflicting/orphan tags fail. Asset basenames must be unique across all listed artifacts. Release assets are not overwritten. The release job does not check out or execute project code.

## Documentation and Pages

```json
{
  "command": "./gradlew :documentation:assembleSite",
  "path": "documentation/build/assembledSite",
  "pages": true,
  "setup": [{"uses": "actions/setup-java@v6.3.0", "with": {"distribution": "temurin", "java-version": "21"}}]
}
```

Set `documentation` to this object. `command` and repository-relative output `path` are required; `runner` defaults to Ubuntu and `cwd` defaults to `.`. `setup` prepares the chosen generator (MkDocs, Dokka, Sphinx, Hugo or any command). Docs validation runs independently of other build jobs and is included in the gate. The site preview is uploaded on every validated run. `pages: true` adds a Pages artifact on stable pushes and a separate deployment job with `pages`/`id-token` write permissions. Enable GitHub Actions as the repository's Pages source. The build uses the validated source revision; no semantic-release version propagation is performed.

## Change detection and action catalog

`"changes": {"ignore": ["README.md", "notes/**"]}` is opt-in. Supported patterns are exact relative file names or recursive directory prefixes ending in `/**`. The dispatcher skips validation only on a push when a complete, nonempty compare-API file list of fewer than 300 items is entirely ignored. Renames check both names. Other events, new branches, missing metadata, ambiguous comparisons and API errors select full validation. `.github` and `gha.config.{json,yaml,yml}` cannot be explicitly ignored. The stable gate still runs, and delivery is skipped on ignored-only pushes. Do not ignore files used by builds, docs or release configuration.

A version comment beside a SHA-pinned action in a YAML configuration (`uses: owner/action@<sha> # v1.2.3`) is repeated in the generated workflow.

Known action catalog keys: `checkout`, `gradle`, `java`, `setup-gradle`, `uv`, `node`, `latex`, `upload`, `download`, `pages-upload`, `pages-deploy`. Defaults are pinned to full 40-character commit SHAs; the generated workflow shows the corresponding release tag as a trailing comment (`# v7.0.1`). `actions` can replace each reference with a fully qualified action and ref; prefer a verified commit SHA, since tag references fail `zizmor` audits. Pin actions used in your own `setup` steps the same way. The generator does not fetch new action versions at generation time; catalog updates ship with new gha-gen releases. Between releases, bots may bump the pinned refs in the generated workflow: `check` accepts such edits and `generate` keeps them until gha-gen itself emits a different ref for that action.

## Renovate

`generate` also writes `.github/renovate.json5`, a managed Renovate configuration extending `config:recommended`. Renovate's built-in manager updates the action pins of the generated workflows, which regeneration keeps until gha-gen moves those pins itself. Its updates of runtime versions and runners in those workflows (`ci.yml` and `publish-*.yml`) are disabled: they would move versions to other release lines than `gha.config.yaml` names, silently changing what CI tests. A regex manager adds the SHA-pinned `uses:` references (`owner/repo@<sha> # <tag>`) in `gha.config.yaml`. `"renovate": false` disables the file (and removes a previously generated one). An object replaces top-level settings, for example `{"extends": ["config:best-practices"], "automerge": true}`; `customManagers` and `packageRules` are added after gha-gen's own. Renovate reads only the first configuration it finds, so a root `renovate.json` takes precedence over the generated file. Merge it into the `renovate` setting or disable generation.
