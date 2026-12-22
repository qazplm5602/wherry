# AGENTS.md

Instructions for AI coding agents working in this repository.

[CONTRIBUTING.md](./CONTRIBUTING.md) is the source of truth for principles,
architecture boundaries, code conventions, and commit style. Read it first.

## Project state

Pre-release: `deploy`, `rollback`, and `doctor` are implemented. Do not describe
unimplemented features as working.

## Verification

- `npm test` (runs `node --test`)
- `node --check <file>` on every JS file you change

## Reminders

- Zero dependencies: never add to `dependencies` or `devDependencies`, and do
  not run `npm install`.
- Do not commit unless asked. Use Conventional Commits when you do.
