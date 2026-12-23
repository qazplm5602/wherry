# CLI

English | [한국어](./cli.ko.md)

For the config file and `.env.<profile>`, see [Configuration](./configuration.md).

## Invocation

```sh
npx wherry <command> [arguments] [options]
```

`npx wherry` alone, or with `-h`, prints help. The examples below leave out `npx`.

## Commands

| Command | Changes the server | Asks for confirmation |
| --- | --- | --- |
| `deploy <profile>` | Yes (no with `--dry-run`) | Yes (no with `--dry-run` or `--yes`) |
| `rollback <profile> [backup]` | Yes | Yes (no with `--yes`) |
| `doctor [profile]` | No | No |

## Common options

| Option | Default | Description |
| --- | --- | --- |
| `-c, --config <path>` | [auto-detected](./configuration.md#file-location) | Config file |
| `--locale <en\|ko>` | [from environment](#language-and-color) | Output language |
| `-h, --help` | | Help for wherry or for a command |
| `-v, --version` | | Version |

## deploy

Builds locally, uploads, and replaces the target.

```sh
wherry deploy <profile> [options]
```

Before the steps below, wherry shows the profile, target, backup directory, and (with `git`) the branch and latest commit. Type the profile name to continue. A pull in step 1 happens after this screen, so the deployed commit can differ from the one shown.

1. Git checks, and `git pull --ff-only` if the branch is behind (with `git`).
2. Run `build`.
3. Check that `source` exists and has the expected `type`.
4. On the server: create the lock, restore the target from a leftover `.old` if it is missing, and delete leftover `.tmp` and `.old` paths.
5. Upload to `<target>.tmp` with rsync and set permissions.
6. Copy the current target to `BACKUP_DIR`. Skipped on a first deploy.
7. Swap: move the target to `<target>.old`, move `.tmp` to the target, delete `.old`.
8. Run `after`.
9. Run the health check.
10. Release the lock.

The swap is two `mv` commands, so the target is briefly missing between them. This is not a zero-downtime deploy.

The lock is `wherry.lock` in the parent directory of the target. The SSH user needs write permission there, and two targets in the same parent cannot be deployed at once.

| Option | Default | Description |
| --- | --- | --- |
| `--dry-run` | off | [Preview](#dry-run) without changing the server |
| `--yes` | off | Skip the confirmation |

```sh
wherry deploy prod --dry-run
wherry deploy prod
wherry deploy prod --yes
```

If it fails:

- Before step 7: the target is not replaced.
- At step 7: the previous version is put back. If that also fails, exit code 3 with a recovery command.
- At step 8: there is no automatic rollback. The new version stays, and the health check does not run.
- At step 9: the new version stays, unless [`health.autoRollback`](./configuration.md#health) is on. It applies only here, not on a first deploy that had no existing target to back up, and the exit code is 1 even when it succeeds.
- Connection lost during backup, swap, `after`, or an automatic rollback: wherry cannot confirm the result, so it exits with code 3 and leaves the lock. See [Recovery](#recovery).

Ctrl+C during backup, swap, or `after` lets that step finish and then stops.

## rollback

Restores a backup.

```sh
wherry rollback <profile> [backup] [options]
```

The confirm screen shows which backup will be restored.

1. Create the lock and clean up as in `deploy`.
2. Copy the backup to `<target>.tmp`.
3. Save the current target as a `rollback_*` backup.
4. Swap.
5. Run `after`.
6. Run the health check. There is no automatic rollback here.
7. Release the lock.

| Argument or option | Default | Description |
| --- | --- | --- |
| `[backup]` | latest deploy backup | Backup name in `BACKUP_DIR` |
| `--yes` | off | Skip the confirmation |

Without `[backup]`, wherry always picks the latest backup made by a deploy. Running it again restores the same backup, not an older one. To go further back, name the backup. To undo a rollback, name the `rollback_*` backup. These are counted [separately](./configuration.md#backup) from deploy backups.

```sh
wherry rollback prod
wherry rollback prod my-app_20260410120000
```

If it fails: the rules for swap, `after`, and a lost connection are the same as in `deploy`. With no matching backup, it stops without changing the target.

## doctor

Checks your setup and reports every failed check instead of stopping at the first.

```sh
wherry doctor [profile] [options]
```

1. Check Node.js.
2. Load the config and `.env.<profile>` (with a profile).
3. Check local `git`, `ssh`, and `rsync`.
4. With `--remote`: check the SSH connection, server rsync, the target parent and `BACKUP_DIR`, and leftover lock, `.tmp`, or `.old` paths.

| Option | Default | Description |
| --- | --- | --- |
| `--remote` | off | Read-only server checks. Needs a profile |

`-c` also needs a profile. `doctor` does not run `build`, `after`, or `health.command`.

```sh
wherry doctor
wherry doctor prod
wherry doctor prod --remote
```

If a check fails, the exit code is 1. Warnings alone exit with 0.

## Dry-run

`wherry deploy <profile> --dry-run` does not change the server, but it still:

- runs the git checks, including `git fetch` (no pull)
- runs `build`
- connects over SSH to read the target and lock state
- runs `rsync --dry-run`
- writes a local log and prunes old ones, if `log` is set

Backup, swap, `after`, and the health check are skipped. The screen shows the number of rsync output lines, not the file list. To read the list, set [`log`](./configuration.md#log) and open the `dry-run-*.log` file.

## CI and non-interactive runs

Without a terminal, `deploy` and `rollback` are cancelled with exit code 1 unless you pass `--yes`. `--yes` skips the only confirmation.

Server values are read only from `.env.<profile>`, not from environment variables, so [create that file](./configuration.md#where-values-come-from) in the job. SSH runs in batch mode: the key must work without a prompt and the host key must already be known.

## Exit codes

| Code | Meaning |
| --- | --- |
| 0 | Success |
| 1 | Failed, aborted, or cancelled |
| 2 | Invalid arguments |
| 3 | Server state is uncertain. Check the server |

## Language and color

The language is `--locale` if given. Otherwise the first non-empty value of `WHERRY_LANG`, `LC_ALL`, and `LANG` is used: Korean if it starts with `ko`, else English.

Color is used only on a terminal. Setting `NO_COLOR` turns it off.

## Recovery

**Leftover `wherry.lock`.** A deploy or rollback stops with "Another deploy is in progress (lock exists)". Make sure none is running, then run the `rm -rf` command that wherry prints, or check with `wherry doctor <profile> --remote`. The same message appears if the lock cannot be created, so also check write permission on the parent directory.

**Exit code 3.** wherry could not confirm the result, and it leaves the lock in place. Look at the target, `<target>.old`, and `<target>.tmp` on the server. Restore the target if needed, using the printed command when there is one, then remove the lock.
