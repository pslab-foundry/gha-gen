## [2.9.0](https://github.com/pslab-foundry/gha-gen/compare/2.8.0...2.9.0) (2026-12-26)

### Features

* package.json decides the Node version of external semantic-release ([#47](https://github.com/pslab-foundry/gha-gen/issues/47)) ([8c1e382](https://github.com/pslab-foundry/gha-gen/commit/8c1e38207141ab7df04e199e60598b817eaa1da2))

### Bug Fixes

* Python suites run on their own version when .python-version names another ([#48](https://github.com/pslab-foundry/gha-gen/issues/48)) ([4e935fd](https://github.com/pslab-foundry/gha-gen/commit/4e935fdf14236a5cc5f5b874b04840617506d19e))

## [2.8.0](https://github.com/pslab-foundry/gha-gen/compare/2.7.0...2.8.0) (2026-12-25)

### Features

* components may wait for the Build of others they need ([#46](https://github.com/pslab-foundry/gha-gen/issues/46)) ([bf0e7a8](https://github.com/pslab-foundry/gha-gen/commit/bf0e7a85664d1a291a7143ce82b1baf48306781c))

## [2.7.0](https://github.com/pslab-foundry/gha-gen/compare/2.6.0...2.7.0) (2026-12-25)

### Features

* generated jobs do each thing once, and only where it is needed ([#43](https://github.com/pslab-foundry/gha-gen/issues/43)) ([a4332b5](https://github.com/pslab-foundry/gha-gen/commit/a4332b54890934f34d5c24af42cdd04a7410980f)), closes [#29](https://github.com/pslab-foundry/gha-gen/issues/29) [#30](https://github.com/pslab-foundry/gha-gen/issues/30) [#34](https://github.com/pslab-foundry/gha-gen/issues/34) [#35](https://github.com/pslab-foundry/gha-gen/issues/35)
* generated workflows and scripts explain themselves in concise comments ([#44](https://github.com/pslab-foundry/gha-gen/issues/44)) ([cd1c261](https://github.com/pslab-foundry/gha-gen/commit/cd1c2611dfee43a221c00a325b13d94bc770c221)), closes [#23](https://github.com/pslab-foundry/gha-gen/issues/23)
* LaTeX documents set TeX macros and are named after their id ([#40](https://github.com/pslab-foundry/gha-gen/issues/40)) ([677a335](https://github.com/pslab-foundry/gha-gen/commit/677a335b9b49012f40b2f430b08f4fdb97acbd3c)), closes [#26](https://github.com/pslab-foundry/gha-gen/issues/26) [#28](https://github.com/pslab-foundry/gha-gen/issues/28)
* release lines run as written, and scripts live in .github/scripts/gha-gen ([#41](https://github.com/pslab-foundry/gha-gen/issues/41)) ([21c3f94](https://github.com/pslab-foundry/gha-gen/commit/21c3f945bb5589b2ee73c8f54f8e70f5e8838702)), closes [#22](https://github.com/pslab-foundry/gha-gen/issues/22)
* retention, scripts per command and toolchain names are configurable ([#45](https://github.com/pslab-foundry/gha-gen/issues/45)) ([b42cd3d](https://github.com/pslab-foundry/gha-gen/commit/b42cd3d4a9b46d8d83f81ecc6a5ce356bb389721)), closes [#11](https://github.com/pslab-foundry/gha-gen/issues/11) [#17](https://github.com/pslab-foundry/gha-gen/issues/17) [#18](https://github.com/pslab-foundry/gha-gen/issues/18)
* steps, scripts, report artifacts and pins are named for their reader ([#42](https://github.com/pslab-foundry/gha-gen/issues/42)) ([56d7f84](https://github.com/pslab-foundry/gha-gen/commit/56d7f842aeb858cf5ce389f05b3299a1bf514ba3)), closes [#31](https://github.com/pslab-foundry/gha-gen/issues/31) [#32](https://github.com/pslab-foundry/gha-gen/issues/32) [#33](https://github.com/pslab-foundry/gha-gen/issues/33)

## [2.6.0](https://github.com/pslab-foundry/gha-gen/compare/2.5.1...2.6.0) (2026-12-25)

### Features

* Build leaves tests to the Test stage, and Test waits for its own component's Build ([#39](https://github.com/pslab-foundry/gha-gen/issues/39)) ([893b6af](https://github.com/pslab-foundry/gha-gen/commit/893b6af3524bf70f9bb0237b28252c793b8ef3ca)), closes [#27](https://github.com/pslab-foundry/gha-gen/issues/27) [#36](https://github.com/pslab-foundry/gha-gen/issues/36)

## [2.5.1](https://github.com/pslab-foundry/gha-gen/compare/2.5.0...2.5.1) (2026-12-25)

### Bug Fixes

* delivery jobs restore no cache and have a time budget ([#37](https://github.com/pslab-foundry/gha-gen/issues/37)) ([6449f65](https://github.com/pslab-foundry/gha-gen/commit/6449f658cab7b79b21da3fe37febc824e5d675c0)), closes [#24](https://github.com/pslab-foundry/gha-gen/issues/24) [#25](https://github.com/pslab-foundry/gha-gen/issues/25)

## [2.5.0](https://github.com/pslab-foundry/gha-gen/compare/2.4.0...2.5.0) (2026-12-23)

### Features

* scripts are named after what they run: the command for unnamed steps, the workflow for publications ([1ea07b9](https://github.com/pslab-foundry/gha-gen/commit/1ea07b9746d2e1354ba280065ebc71c693fc8ce8))
* setup steps of the configuration run the latest release of what their versions leave open ([10462f7](https://github.com/pslab-foundry/gha-gen/commit/10462f78712fbfcee0c7829e3adc02e30d2e9508))

## [2.4.0](https://github.com/pslab-foundry/gha-gen/compare/2.3.0...2.4.0) (2026-12-23)

### Features

* exact runtime releases, updated by Renovate within what the configuration leaves open ([#20](https://github.com/pslab-foundry/gha-gen/issues/20)) ([a677a30](https://github.com/pslab-foundry/gha-gen/commit/a677a301df66300affab61a40fa7e0a04f85cce7))
* Gradle publications pass the version under a configurable property ([57fb0cb](https://github.com/pslab-foundry/gha-gen/commit/57fb0cbdd27216e50f7fe8b1609ebb1361a84d41)), closes [#8](https://github.com/pslab-foundry/gha-gen/issues/8)
* local Git hooks for static checks, commit messages and pushes ([fef7828](https://github.com/pslab-foundry/gha-gen/commit/fef7828bc768a50f6c6e24244ba9a5596cfb7d2d))
* Node build scripts and coverage summary, managed release dry run ([7fd0503](https://github.com/pslab-foundry/gha-gen/commit/7fd0503179f9a1258a5bececd1d8117109858e15))
* one-line commands longer than scripts.width become scripts, overridable with --script-width ([04893e7](https://github.com/pslab-foundry/gha-gen/commit/04893e73d189a177fc9b975794bf25834471107f)), references [#17](https://github.com/pslab-foundry/gha-gen/issues/17)
* YAML by default, Mermaid graph and explorer UI ([#12](https://github.com/pslab-foundry/gha-gen/issues/12)) ([06dca49](https://github.com/pslab-foundry/gha-gen/commit/06dca49c4a94ded0796c7b57aae96df6b486e443))

### Bug Fixes

* a missing coverage report warns instead of failing the job ([5798598](https://github.com/pslab-foundry/gha-gen/commit/57985981cc9e07abe4678d9760850341843eab16))
* Renovate no longer bumps runtime versions or runners in generated workflows ([5c51c03](https://github.com/pslab-foundry/gha-gen/commit/5c51c03a4ad0e4b9633a926df6447ddee24eeb46))
* the Configuration type accepts every key the schema does ([93e3c16](https://github.com/pslab-foundry/gha-gen/commit/93e3c16a6b1df8c34e157895e96143df9c8a3d1f))
* the release dry run may push, as semantic-release checks even in dry-run mode ([743470c](https://github.com/pslab-foundry/gha-gen/commit/743470cd4da48afa3804b4b26f0f2d59aad0e4df))

## [2.3.0](https://github.com/pslab-foundry/gha-gen/compare/2.2.0...2.3.0) (2026-12-20)

### Features

* link deployments to the Pages site and to a destination's url ([54038ba](https://github.com/pslab-foundry/gha-gen/commit/54038bad5add16d57a3f8c834919b5ce35f69ba4))

## [2.2.0](https://github.com/pslab-foundry/gha-gen/compare/2.1.0...2.2.0) (2026-12-20)

### Features

* name a single-component stage's jobs without the component; drop "(with checks)" ([d0dd5dd](https://github.com/pslab-foundry/gha-gen/commit/d0dd5dd5db15c20091379559fbfe193c379d2eda))

## [2.1.0](https://github.com/pslab-foundry/gha-gen/compare/2.0.0...2.1.0) (2026-12-20)

### Features

* one summary per phase: the gate's and the release's ([671b93b](https://github.com/pslab-foundry/gha-gen/commit/671b93b14666866b66beac305edef5e47b8b5c69))

## [2.0.0](https://github.com/pslab-foundry/gha-gen/compare/1.2.0...2.0.0) (2026-12-20)

### ⚠ BREAKING CHANGES

* Build runs first; the Check stage is folded into Build and Test
* the Check stage is gone. Task and job ids change from check
  to build (Python static checks) or test (generic commands), so patterns in
  execution.expectedFailures, groups and timeouts that name them must follow.
  Test jobs now wait for the Build jobs by default.

### Features

* run the Build stage first, then Test; fold Check into Build and Test ([2047ab7](https://github.com/pslab-foundry/gha-gen/commit/2047ab71a707cdbc783256de7b9a9658ba6868ed)), closes [#10](https://github.com/pslab-foundry/gha-gen/issues/10)

### Tests

* Build runs first; the Check stage is folded into Build and Test ([b043ba0](https://github.com/pslab-foundry/gha-gen/commit/b043ba0d81c89213e1764c6a1f1c634c49bf095d)), references [#10](https://github.com/pslab-foundry/gha-gen/issues/10)

## [1.2.0](https://github.com/pslab-foundry/gha-gen/compare/1.1.0...1.2.0) (2026-12-20)

### Features

* Gradle JS suites accept Node version sets and a property value template ([d6cb0b9](https://github.com/pslab-foundry/gha-gen/commit/d6cb0b9200e2843fa7b2fe0ddc55871ecf941b2a)), closes [#9](https://github.com/pslab-foundry/gha-gen/issues/9)

## [1.1.0](https://github.com/pslab-foundry/gha-gen/compare/1.0.2...1.1.0) (2026-12-20)

### Features

* Gradle setup steps; command publications with runner, contents and workflow token ([1da2f14](https://github.com/pslab-foundry/gha-gen/commit/1da2f14f399f2033be9194b175748f53de6c4ee4)), closes [#6](https://github.com/pslab-foundry/gha-gen/issues/6) [#7](https://github.com/pslab-foundry/gha-gen/issues/7)

## [1.0.2](https://github.com/pslab-foundry/gha-gen/compare/1.0.1...1.0.2) (2026-12-20)

## [1.0.1](https://github.com/pslab-foundry/gha-gen/compare/1.0.0...1.0.1) (2026-12-20)

## [1.0.0](https://github.com/pslab-foundry/gha-gen/compare/0.2.0...1.0.0) (2026-12-20)

### ⚠ BREAKING CHANGES

* branch pushes are validated on every branch by default;
  an explicit branches.push without ** requires pullRequests: all.
* publication workflows are no longer dispatched at the
  tag ref; dispatch them with -f tag=<tag>. Failed publications fail the
  CI run instead of opening an issue. Destination secrets are passed from
  repository or organization secrets; environment secrets still win.
* task and job ids changed: update execution.groups,
  execution.expectedFailures and execution.timeouts patterns (unmatched
  patterns name the closest current id). The gate job is now gate, named

### Features

* call publication workflows from CI and summarize the release ([866f22a](https://github.com/pslab-foundry/gha-gen/commit/866f22a34da97824d6b21e5110c04cd71b5c8eb2))
* name tasks, jobs, steps, summaries and graphs by stage, component, platform and variant ([512130f](https://github.com/pslab-foundry/gha-gen/commit/512130fdf0bab2bcd3785513182d3cfa355237b9))
* validate every branch push and only external pull requests ([ce7292a](https://github.com/pslab-foundry/gha-gen/commit/ce7292a65943cfed601792b1362593de41fe2a25))

## [0.2.0](https://github.com/pslab-foundry/gha-gen/compare/0.1.0...0.2.0) (2026-12-20)

### Features

* collect JUnit results per task and count them in the gate digest ([0563cb8](https://github.com/pslab-foundry/gha-gen/commit/0563cb8c26d8b8a29fc4aa528aba7999a2f2d67f))
* describe jobs and steps in words and name groups by prefix and runner ([0ee3d3c](https://github.com/pslab-foundry/gha-gen/commit/0ee3d3c305978d2bf2ec9bb1cdb9d1f000fc9494))
* enforce optional page limits on latexmk documents ([175e66a](https://github.com/pslab-foundry/gha-gen/commit/175e66a16140a3350fc0a77c0fd0e06bb7c656c2))
* expand runtime version sets against supported release lines ([64f60c4](https://github.com/pslab-foundry/gha-gen/commit/64f60c411bd893adfe1de2a1049741d5634ef59a))
* generate a managed Renovate configuration by default ([d898593](https://github.com/pslab-foundry/gha-gen/commit/d898593fea9a5dece205110580e9601fa8f2b9cd))
* job matrices as an execution strategy ([bdd0bd3](https://github.com/pslab-foundry/gha-gen/commit/bdd0bd371f3ab008977b99d6ffb36a9706880285))
* keep user edits of generated files on regeneration ([60eeff1](https://github.com/pslab-foundry/gha-gen/commit/60eeff1023434eca1f2d6bb724048266a96ab367))
* let bots update action pins in generated workflows ([021dd87](https://github.com/pslab-foundry/gha-gen/commit/021dd8751ec741389e2fbb53dc152bc52673fc84))
* let Renovate propose action catalog and configuration pin updates ([2911780](https://github.com/pslab-foundry/gha-gen/commit/2911780b1863c7b232cedeadba4f339e532a41ab))
* managed semantic-release with per-destination publication workflows ([f6f0934](https://github.com/pslab-foundry/gha-gen/commit/f6f0934aec758dad38790614c01261855f2e9f22))
* move multi-line workflow scripts into managed .github/scripts files ([53e8110](https://github.com/pslab-foundry/gha-gen/commit/53e8110748e7dda0b3b9034f783bc30abac079f6))
* per-job timeouts and their estimation from past successful runs ([7357acc](https://github.com/pslab-foundry/gha-gen/commit/7357accf848ef16984a8312999de74654b9ec94c))
* publish several validated artifacts in one timestamp release ([ef36005](https://github.com/pslab-foundry/gha-gen/commit/ef360054fe6a834a1c984f85a2c2d6d9545bec29))
* resolve floating runner labels to concrete images when generating ([d54ed7d](https://github.com/pslab-foundry/gha-gen/commit/d54ed7da965e650d7a26ea5e29fce71568a97103))
* restrict push-triggered validation with branches.push globs ([832701c](https://github.com/pslab-foundry/gha-gen/commit/832701cfd23f3886ddd90220427dd971bd1f97c5))
* run known-to-fail tasks without blocking and flag unexpected passes ([c38d267](https://github.com/pslab-foundry/gha-gen/commit/c38d267dd07e6ff2ee0cd9e3d0d0d31401bf2c9a))
* secrets command to report, stub and upload the secrets workflows use ([47cd636](https://github.com/pslab-foundry/gha-gen/commit/47cd6368955af210b314c28067c103eff08fd58c))

### Bug Fixes

* free runner disk space before DanySK LaTeX discovery ([21ee92c](https://github.com/pslab-foundry/gha-gen/commit/21ee92cb1b0657920055f12132e7120a30e80ddd))
* label published images with their source repository ([9593ec7](https://github.com/pslab-foundry/gha-gen/commit/9593ec7b56a585045c8b192075b621270fd11e52))
* run the managed release on Node 26, as semantic-release 26 requires ([ae23d4d](https://github.com/pslab-foundry/gha-gen/commit/ae23d4d1a3fb3b41486bd7a16c1e94c1b405ac83))
* validate same-repository pull requests once; default job time budgets ([867dbb7](https://github.com/pslab-foundry/gha-gen/commit/867dbb7a94fcf981b32519af9b0aca70fdb31613))
