<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/logo-dark.svg" />
    <img src="./assets/logo-light.svg" alt="wherry" width="320" />
  </picture>
</h1>

<p align="center">
  SSH deploy & rollback for environments without CI
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="./docs/cli.md">CLI</a> ·
  <a href="./docs/configuration.md">Configuration</a> ·
  <a href="./examples/">Examples</a>
</p>

<p align="center">
  <sub>🇺🇸 English | <a href="./README.ko.md">🇰🇷 한국어</a></sub>
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/wherry"><img src="https://img.shields.io/npm/v/wherry?logo=npm&style=flat-square" alt="npm version" /></a>
  <a href="./package.json"><img src="https://img.shields.io/node/v/wherry?logo=nodedotjs&style=flat-square" alt="node version" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/npm/l/wherry?style=flat-square" alt="license" /></a>
  <a href="./package.json"><img src="https://img.shields.io/badge/dependencies-0-brightgreen?style=flat-square" alt="zero dependencies" /></a>
</p>

> **Status: pre-release.** Behavior may still change.

```sh
wherry deploy prod
wherry rollback prod
```

Output of `wherry doctor`, which checks your local setup:

```text
  DOCTOR
────────────────────────────────────────────────────────────────
 ✔ Node.js  v24.14.0                                        0.0s
 ✔ Git      2.54.0                                          0.0s
 ✔ SSH      OpenSSH_10.6p1                                  0.0s
 ✔ rsync    openrsync                                       0.0s
────────────────────────────────────────────────────────────────
  Doctor ok   4 check(s) passed  0.0s
```

## Why wherry

Built for environments where you can't run CI or install large tools on the server.

- **In-place deploys**: no symlinks or release directories.
- **Local builds**: only the output is uploaded, so the server needs no Git or build tools.
- **Backup and rollback**: each deploy backs up the previous version, and one command rolls back to it.
- **Zero npm dependencies**: only Node.js built-ins.

## Requirements

- Local: Node.js `>=22`, `ssh`, `rsync`, and `git` only if your config uses `git`
- Server: Linux with `bash`, `base64`, and `rsync`, reachable over SSH without a password prompt

## Install

```sh
npm install --save-dev wherry
npx wherry --help
```

## Quick start

**1. Config.** Create `wherry.config.json` in your project:

```json
{
    "source": "./dist"
}
```

**2. Server.** Create `.env.prod` next to it, and add `.env.*` to `.gitignore`:

```ini
SSH_HOST=user@host
TARGET_PATH=/var/www/my-app
BACKUP_DIR=/home/user/backups/my-app
```

**3. Backup directory.** wherry does not create it:

```sh
ssh user@host mkdir -p /home/user/backups/my-app
```

**4. Check, preview, deploy.** The SSH user needs write access to the parent of `TARGET_PATH`.

```sh
npx wherry doctor prod --remote
npx wherry deploy prod --dry-run
npx wherry deploy prod
```

`deploy` asks you to type `prod`. `--yes` skips that confirmation.

**5. Roll back.**

```sh
npx wherry rollback prod
```

A first deploy over an empty path makes no backup, so there is nothing to roll back to yet.

## What happens on the server

wherry takes a lock next to the target, uploads to `<target>.tmp`, copies the current target to `BACKUP_DIR`, and moves the new version into place. Then it runs your `after` command and health check, if set.

Know this before your first deploy:

- **A directory deploy replaces the whole target.** Files that exist only on the server, and files you exclude with `ignore`, are gone from the new directory.
- **Permissions are reset.** Files become 644 and directories 755, so execute permission is lost.
- **`BACKUP_DIR` must exist.** If the target exists and the directory does not, the deploy fails.
- **The target is briefly missing during the swap.** It takes two `mv` commands.

## Non-goals

- Multi-server orchestration
- Framework-specific recipes
- Remote builds
- Windows target servers
- Zero-downtime folder swaps

## Documentation

- [CLI](./docs/cli.md): commands, options, exit codes, recovery
- [Configuration](./docs/configuration.md): config file and `.env.<profile>`
- [Examples](./examples/)

## Contributing & License

Contributions are welcome. See [CONTRIBUTING.md](./CONTRIBUTING.md).
Released under the [MIT License](./LICENSE).
