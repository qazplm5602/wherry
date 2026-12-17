# Contributing to wherry

Thanks for your interest! wherry is in early design, so the rules below are the
contract the code is meant to follow as it gets written.

## Core principles

- **Zero runtime dependencies.** Only `node:` built-ins plus the local `git`,
  `ssh`, and `rsync` binaries. Do not add anything to `dependencies`.
- **No server layout changes.** wherry deploys onto existing servers as-is.
  Nothing needs to be installed or reorganized remotely.
- **Linux target servers.** Remote scripts may assume a POSIX/Linux shell.
- **Node `>=22`** (provisional).

## Architecture boundaries

- `runner` does not import `steps` or `ui`.
- `steps` do not import each other. They communicate only through `ctx`.
- `console.log` is allowed only in `ui/`.
- `process.exit` is allowed only in the entry point (`bin/`).
- Use `StepStop` for controlled aborts (expected stop conditions), not ad-hoc
  throws or exits.
- Server-side shell scripts use `set -u` but **not** `set -e`. Under `set -e` a
  failing command ends the script silently, skipping the cleanup and rollback
  handling we need to run. Check exit codes explicitly instead.

## Code conventions

- ESM only: `node:` prefix for built-ins and an explicit `.js` extension on
  relative imports.
- Named exports only; no default exports.
- Top-level `function` declarations (not arrow functions assigned to `const`).
- 4-space indent, double quotes, semicolons.
- No bracket spacing: `{a: 1}`, not `{ a: 1 }`.
- Comments explain *why*, not *what*. Omit comments on obvious code; add a
  short inline comment (1–2 lines) only for a non-obvious *why*, such as a
  workaround, an edge case, or an external constraint.
- Write comments in English.

### Naming

- No type suffixes (`Fn`, `Data`, `Obj`, `Arr`); name by role, e.g.
  `askConfirmation`, `preflight`.
- No arbitrary abbreviations (`cmd`, `stamp`, `sub`, `dry`). Allowed:
  `ctx`, `t`, `cwd`, `env`, `dir`, `ssh`, `tty`, `ms`, `args`.
- Functions start with a verb: `create*`, `validate*`, `run*`, `read*`,
  `list*`, `is*`/`has*`, `format*`, `render*`.
- Event callbacks use `on*` (`onLine`); injected actions use a verb phrase
  (`askConfirmation`).
- Booleans are for true/false only. For result objects or multi-state values,
  do not use a bare past participle (`swapped`, `released`, `restored`); use
  `*Result` or `*Status`.
- Use one name per concept across the codebase (`timestamp`, `baseName`,
  `unlockCommand`).

See `.editorconfig` for whitespace settings.

## Commits & pull requests

- Use English [Conventional Commits](https://www.conventionalcommits.org/):
  `feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `chore:`.
- Run `npm test` before opening a PR.
- Never commit secrets. `.env` and `.env.*` are git-ignored (only
  `.env.example` is tracked).

## AI assistance policy

AI tools are welcome. However, you must understand every line you submit and be
able to explain and defend it in review. Write PR descriptions in your own
words; do not paste unreviewed model output.
