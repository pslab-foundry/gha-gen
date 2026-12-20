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
