<p align="center">
  <img src="./assets/logo.svg" alt="wherry logo" width="88" />
</p>

<h1 align="center">wherry</h1>

<p align="center">
  SSH deploy & rollback for existing servers. Zero dependencies, no server changes.
</p>

<p align="center">
  English | <a href="./README.ko.md">한국어</a>
</p>

> **Status: early scaffolding (WIP).** The project is in design. No commands
> are implemented yet, and everything below describes the intended direction,
> not current behavior.

## Why wherry

- **In-place swap.** Upload to a `.tmp` path next to the target, then `mv` it
  into place. No symlinks, no release directories, no changes to your server
  layout.
- **Zero dependencies.** Node.js built-ins plus the `git`, `ssh`, and `rsync`
  you already have.
- **Human-in-the-loop safety.** Guardrails that show what will change and ask
  for confirmation before touching a server.
- **Files and folders.** Deploy a single artifact or a whole directory.

## Non-goals

- Multi-server orchestration
- Framework-specific recipes
- Remote builds
- Windows target servers
- Zero-downtime folder swaps

## Requirements

- Node.js `>=22` (provisional)
- A Linux target server reachable over `ssh`, with `rsync` available

## Contributing & License

Contributions are welcome. See [CONTRIBUTING.md](./CONTRIBUTING.md).
Released under the [MIT License](./LICENSE).
