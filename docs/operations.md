# Operation and adoption

## Adopt an existing repository

1. Install or link the generator, then run `gha-gen inspect` and `gha-gen init --profile PROFILE`.
2. Compare the project build tasks, compatibility versions, release branches, secret names and site outputs with an example in `examples/`. Adjust the JSON configuration. Inspect `gha-gen plan` and `gha-gen render`.
3. Run `gha-gen validate`. If installed, run `gha-gen validate --actionlint --zizmor` to apply external workflow checks. Built-in actions are SHA-pinned; pin actions in your own `setup` steps likewise.
4. Run `gha-gen diff`. A file at `.github/workflows/ci.yml` that was not generated is an ownership conflict. Back it up or rename it before `generate`; remove or disable superseded workflows only when the replacement has been tested. Existing other workflows are unmanaged and remain intact.
5. Run `gha-gen generate`, then `gha-gen check`. Commit the configuration file and all generated files (workflows, `.github/scripts/`, `.github/renovate.json5`, `.releaserc.yaml` if any, and `.github/gha-gen.lock.yaml`) together. Run `gha-gen secrets` to find the secrets delivery needs.
6. Push a test branch (every branch push is validated by default) and exercise the generated workflow with release disabled. Inspect every compatibility suite, artifact and log. For a required check, select the **Gate** job in the repository's ruleset after observing its actual check name. Pull requests from branches of the repository rely on the branch push run: its `Gate` satisfies the requirement, while the pull request run's gate is named `Gate · on push`. Since a branch push validates the branch as it is, not merged into its base, also require branches to be up to date before merging, or use the merge queue (`mergeQueue: true`). Enable release and Pages only after the validation pipeline succeeds.

The generator reads the filesystem locally and does not change remote repository settings or automatically push commits.

## Change and maintenance workflow

Edit the configuration (or try changes in `gha-gen ui` and save them from there), run `gha-gen diff`, then `gha-gen generate`. Commit configuration and generated output in the same commit. Use `gha-gen check` in CI to prevent drift. Generated files may be edited. `generate` merges the edits with the new output, line by line, against the output recorded in the lock: edits survive as long as they do not touch the lines the generator changes. When they do, `generate` asks whether to overwrite the edits with the generated content or to cancel; without a terminal it cancels unless `--overwrite` is given, and `check` reports the file as a `conflict`. To keep an edit for good, prefer expressing it in configuration when an option exists. Never edit the lock merely to bypass a conflict.

Keep generated text files in LF line endings (`*.yml text eol=lf`, `*.json text eol=lf`, `*.json5 text eol=lf`, `*.yaml text eol=lf`, `*.sh text eol=lf` in `.gitattributes`) to keep diffs clean across operating systems; Windows line endings in a checkout are not mistaken for edits. Renovate can update the generator's pinned npm version; regenerate the workflow as part of the corresponding update PR. Bots may update the SHA-pinned action refs (`@<sha> # <tag>`) in generated workflows directly, like any other edit; `generate` keeps them until the generator itself emits a different ref for that action, which then wins without a conflict. Exclude only `.github/gha-gen.lock.yaml` from bot updates. Locks of gha-gen 2.3 and earlier (`.github/gha-gen.lock.json`) are read and replaced by the YAML lock on the next `generate`.

## Release configuration

- With managed semantic-release (`managed: true`), gha-gen writes `.releaserc.yaml` and runs a pinned semantic-release itself; the first release of a repository without version tags is `1.0.0`, so tag the last released commit (e.g. `0.1.0`) beforehand to continue an existing version line. Changelog commits land on the stable branch: merge it back into development branches before fast-forwarding them again.
- With external semantic-release, retain the project's release configuration and commit `package-lock.json`. The generator does not install semantic-release in such projects or alter `package.json`, release configuration, registries or package versions. The existing config must authorize the same stable branches, and must map the supplied credential environment names.
- Use GitHub's protected branches and environments, configure publishing secrets or trusted publishers, and grant only the needed permissions. If a project uses a PAT or GitHub App token for release commits, map it explicitly. A workflow token may not trigger subsequent workflows; plan accordingly.
- For a timestamp release, select a single artifact with unique asset basenames. Use a packaging script to bundle sources, PDFs and reports together. Tags target the exact validated SHA; no release overwrites are made. Timestamp tags include the run ID for repeatability across reruns and collision avoidance.
- The `Gate` check covers validation, not delivery. Require it in branch protection; workflows generated by gha-gen 0.2 and earlier named it `CI gate`, so update the required check when regenerating. A failed managed publication fails the workflow run after the release (the commit shows a failed check, though it was validated and released); the `Release summary` names the failed destinations and how to retry them. Configure additional monitoring as needed.
- Pages must be configured to deploy through GitHub Actions. Documentation is generated from the validated revision rather than a newly computed semantic-release version.

## Secrets

Publication and release workflows read secrets (registry tokens, signing keys). `gha-gen secrets` scans every workflow under `.github/workflows`, generated, edited or your own, for `secrets.NAME` references in expressions, except `GITHUB_TOKEN`. Through an authenticated `gh` it reports each secret as set (on the repository, available from the organization, or in the deployment environment of every job using it) or missing, with the workflows and jobs that use it, and exits 1 while any is missing.

1. `gha-gen secrets --stub` appends an empty `NAME=` entry, commented with where it is used, for each missing secret to `.env` (another file with `--file`). Existing entries are never changed. It warns when Git does not ignore the file: add it to `.gitignore`.
2. Fill in the values. Lines follow the dotenv format: `NAME=value`, optional `export`, `#` comments, and single- or double-quoted values that may span lines (for example PEM keys; double quotes accept `\n`, `\"` and `\\` escapes).
3. `gha-gen secrets --set` uploads the missing secrets that have a value as repository secrets with `gh secret set`, passing each value on standard input only; values never appear in arguments or output. Secrets already set anywhere are left alone, and it refuses to read a file tracked by Git. Secrets meant for one environment only, or for the organization, are set with `gh secret set --env` or `--org` instead.

## Inspect runner allocation

`gha-gen explain` reports the number of logical validation tasks, physical validation jobs and total workflow jobs. `gha-gen plan` exposes the full task allocation, including backend options. `gha-gen graph` emits a Mermaid flowchart, which GitHub renders in Markdown (`--detail logical` for stages and workflow files, `physical,+steps,+actions` for everything); `gha-gen ui` serves the same graph on `127.0.0.1`, lets you click a node to see its YAML, and redraws it as you edit the configuration, which it saves only on request. The page loads Mermaid from jsDelivr. Use `parallel` as a baseline, then compare `by-runtime`, `compact` or `matrix` for the same coverage configuration. Measure aggregate runner minutes, critical-path duration, cache hit rates and outcome completeness using actual workflow runs. Reduced allocations are not evidence of proportional cost or latency reduction.

Once a few runs have succeeded, `gha-gen timeouts` (with an authenticated GitHub CLI in a clone of the repository) prints an `execution.timeouts` snippet from their job durations. Review it, merge it into the configuration and regenerate.

## Known operational constraints

- Configurations are YAML or JSON; workflows are YAML. Discovery uses conservative file heuristics: it reads simple `requires-python` bounds (`>=`, `>`, `<`, `<=`, `~=`) to suggest CPython versions, picks `build`, `lint`, `check` and `test` npm scripts that exist, and detects the Kotlin Multiplatform plugin in root build scripts. It does not inspect Gradle tasks, interpret other PEP 440 specifiers or infer complete monorepo layouts.
- The compiler emits one validation workflow, plus one workflow per managed publication destination; it does not build reusable workflow hierarchies. Logical task IDs stay explicit; `strategy: matrix` folds equivalent jobs into GitHub job matrices whose cells are listed one by one. Very large configurations may need separate workflows to remain within GitHub limits.
- Test-result memoization, live check-run updates, historical coverage baselines and automated version-catalog refresh are not included. Existing dependency caches are used where the selected setup action supports them.
- Built-in toolchains need hosted runner capabilities and correctly configured project tasks. Gradle legacy/JS/Native suites require the project to implement the declared task/property contract. A successful command can still be a no-op inside the build tool; configure the project to fail unexpected skips.
- This is not a general workflow importer. `inspect` suggests profiles and never rewrites existing YAML. Migration is explicit and conservative.

## Limitations

gha-gen does not infer a full Gradle project model, provision Gradle test toolchains automatically, memoize successful test results or perform cost-based optimisation; it provides deterministic grouping heuristics, build-tool caching and history-based timeout suggestions. It adopts an existing external semantic-release setup as is, or generates its own (`managed: true`); it does not edit other release configuration. Built-in actions are pinned to verified commit SHAs; actions inside composite actions are not re-pinned. Review task names, runner labels, toolchain availability and release credentials before enabling delivery.
