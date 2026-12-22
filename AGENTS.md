# Development conventions

- Use strict TypeScript, ESM, minimal dependencies, and a public API under `src/api`.
- Keep implementation under `src/internal`, avoid exporting internals from the package root.
- Follow test-driven development. Commit failing specifications (`test:`) separately from implementation (`feat:`, `fix:`, `refactor:`). Completed feature sequences must pass `npm test`.
- Use conventional commits. Prefer small, cohesive changes. Keep each primary public type in an appropriate file.
- Generated workflows are deterministic. Do not edit them directly; change configuration and regenerate.
- Update PLAN.md checkboxes only for completed, verified work. Keep README and docs user-facing, not progress reports.
- Git hooks are mandatory. `npm ci` installs them (npm `prepare`); in a clone that has not run it, run `npm run install-hooks` before the first commit. Never skip them (`--no-verify`), never uninstall them, and fix what they report instead. Commit messages must be Conventional Commits and carry no AI-assistant signature (no `Co-Authored-By` naming an assistant, no "Generated with" footer).
- Use `npm ci`, `npm run lint`, `npm run bugfind`, `npm test`, `npm run generate`, `npm run check`; `npm run format` fixes style.
