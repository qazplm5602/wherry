# Configuration

English | [한국어](./configuration.ko.md)

wherry reads two files: a config file that says what to deploy, and `.env.<profile>` that says where. For commands and options, see [CLI](./cli.md).

## Minimal example

`wherry.config.json`:

```json
{
    "source": "./dist"
}
```

`.env.prod`, in the same directory:

```ini
SSH_HOST=user@host
TARGET_PATH=/var/www/my-app
BACKUP_DIR=/home/user/backups/my-app
```

Full examples are in [examples/](../examples/).

## File location

Without `-c`, wherry looks for `wherry.config.json` or `wherry.config.mjs` in the current directory and in `deploy/`. It does not search parent directories. It stops if it finds more than one file, or a `wherry.config.js` or `.cjs` file.

`-c <path>` accepts any `.json` or `.mjs` file. The path is relative to the current directory.

## Where values come from

| Source | Sets |
| --- | --- |
| Config file | What to deploy and how: [all keys](#keys) |
| `.env.<profile>` | Server address and server paths |
| Command line | Profile name, config path, language, and command options such as `--dry-run` and `--yes` |

Server values are read only from the `.env.<profile>` file next to the config file. Shell environment variables such as `SSH_HOST` are ignored, so a CI job has to write this file. Values in the file are not exported to `build` either. A `.mjs` config can read them through a [function export](#function-export).

Keep `.env.*` and SSH private keys out of git. With `git` set, an untracked file also stops the deploy.

## `.env.<profile>` keys

`wherry deploy prod` reads `.env.prod`. A profile name may contain letters, digits, `_`, and `-`.

| Key | Required | Description |
| --- | --- | --- |
| `SSH_HOST` | Yes | `user@host`, a host name, or an alias from your SSH config |
| `SSH_PORT` | No | 1 to 65535 |
| `SSH_KEY` | No | Private key file. Use an absolute path, a path starting with `~/`, or a path relative to `.env.<profile>`. Only this key is offered when set |
| `TARGET_PATH` | Yes | File or directory to replace on the server. Its parent directory must exist |
| `BACKUP_DIR` | Yes | Directory for backups. Keep it outside `TARGET_PATH` |
| `LOG_PATH` | No | Server log file. One line is appended per deploy or rollback that took the lock |

Server paths must be absolute, must not be `/`, and must not contain `.`, `..`, or empty segments.

wherry does not create `BACKUP_DIR`. If it is missing and the target already exists, the deploy fails at the backup step. Create it first, writable by the SSH user.

## Keys

| Key | Type | Default | Description |
| --- | --- | --- | --- |
| `$schema` | string | none | Schema path for your editor |
| `root` | string | config directory | Base directory for relative paths, `build`, and git |
| `source` | string | required | File, directory, or glob to deploy |
| `type` | `"auto"`, `"dir"`, `"file"` | `"auto"` | Expected kind of `source` |
| `git` | object | off | Git guard |
| `git.branch` | string | required in `git` | Branch you must be on |
| `build` | string | off | Local build command |
| `after` | string | off | Server command run after the swap |
| `health` | object | off | Health check after `after` |
| `health.command` | string | required in `health` | Server command that exits 0 when healthy |
| `health.timeout` | number above 0 (seconds) | `60` | How long to keep retrying |
| `health.interval` | number above 0 (seconds) | `3` | Wait between attempts |
| `health.autoRollback` | boolean | `false` | Roll back when a deploy fails the check |
| `backup` | object | `{}` | Backup retention |
| `backup.keep` | integer, 1 or more | `10` | Backups to keep |
| `ignore` | string or string[] | none | Exclusions for directory deploys |
| `log` | object | off | Local log files |
| `log.dir` | string | `"logs"` | Local log directory |
| `log.keep` | integer, 0 or more | `20` | Log files to keep. `0` keeps all |

## Key details

### `root`

Relative to the directory of the config file, and the directory must exist. It is the base for `source`, the `ignore` file, `log.dir`, and the working directory of `build` and git.

If the config file is in `deploy/`, the default `root` is `deploy/` too. You usually need `"root": ".."`. `.env.<profile>` stays next to the config file.

### `source`

Relative to `root`. A glob such as `./build/libs/app-*.jar` must match exactly one path. It is resolved after `build`.

### `type`

`auto` takes the kind of `source`. `dir` or `file` stops the deploy if `source` is something else. A deploy also stops if the existing target is the other kind.

A directory deploy replaces the whole target. Files that exist only on the server, and files excluded by `ignore`, are not in the new directory.

Uploaded files get mode 644 and directories 755, so execute permission is lost. Run scripts through an interpreter (`bash run.sh`), or set the mode again in `after`.

### `git`

With `git.branch` set, the deploy stops unless you are on that branch, the working tree is clean (untracked files count), and there are no unpushed commits. It fetches from `origin`.

If your branch is behind, wherry runs `git pull --ff-only` after you confirm. The commit on the confirm screen can therefore differ from the commit that is deployed.

### `build`

Run with `sh -c` in `root`. A non-zero exit stops the deploy.

`WHERRY_PROFILE` holds the profile name, so each profile can have its own build:

```json
{
    "source": "./dist",
    "build": "npm run build:$WHERRY_PROFILE"
}
```

wherry sets it from the command line and overrides any value from your shell. It is not available on the server, in `after` or `health.command`.

### `after`

Runs on the server with `bash` after the swap, on deploy and rollback. If it fails on a deploy, there is no automatic rollback: the new version stays in place.

`after` and `health.command` follow the same rules:

- They run with `set -u` and without `set -e`. Only the last command's exit status counts, so chain steps with `&&`.
- They cannot take input. A command that reads standard input can consume the rest of the wherry script and end with exit code 3. Add `< /dev/null` to such commands.
- `sudo` must work without a password.

### `health`

wherry retries `health.command` every `interval` seconds until it succeeds or `timeout` runs out. `timeout` does not interrupt an attempt that is already running, so limit the command itself, for example `curl -fsS --max-time 5 http://127.0.0.1:8080/health`.

`autoRollback` applies only when the health check of a `deploy` fails. It restores the backup made by that deploy, runs `after` again, and deletes the failed version. A first deploy with no existing target has no backup, so nothing is rolled back. The exit code is 1 even when the rollback succeeds.

### `backup`

Each deploy copies the current target to `BACKUP_DIR` as `<name>_<YYYYMMDDHHmmss>`, using server time. `<name>` is the last part of `TARGET_PATH`: `/var/www/my-app` gives `my-app_20260410120000`. A rollback saves the state it replaces as `rollback_<name>_<YYYYMMDDHHmmss>`. `backup.keep` applies to each of the two groups separately.

### `ignore`

A string is a path to an exclude file (relative to `root`). An array is a list of patterns. Both use rsync exclude syntax and apply only to directory deploys. An empty string or array is an error, so leave the key out if you exclude nothing.

```json
{
    "source": "./dist",
    "ignore": [".DS_Store", "*.map"]
}
```

### `log`

Local logs are off unless `log` is present. `"log": {}` turns them on with the defaults. Each deploy, dry-run, or rollback writes `<command>-<date>-<time>.log` with command output, including the rsync file list. The time is local. `log.keep` counts all three kinds together. `doctor` writes no log.

With `git` set, add the log directory to `.gitignore`. The log is created before the clean-tree check.

Values of other keys in `.env.<profile>` whose names look secret (such as `*_TOKEN` or `*_PASSWORD`) are masked in local logs if the value is at least 4 characters long.

## `.mjs` config

Use `.mjs` when a value has to be computed. The file must default-export a plain object or a function.

```js
/** @type {import("wherry").RawConfig} */
const config = {
    source: "./build/libs/app-*.jar",
    type: "file",
    build: process.env.SKIP_BUILD === "1" ? undefined : "./gradlew bootJar",
};

export default config;
```

`process.env` holds your shell environment plus `WHERRY_PROFILE`, not the values from `.env.<profile>`. Import only `node:` built-ins and relative `.js` or `.mjs` files. If an import cannot be resolved, wherry stops.

To deploy several profiles through the wherry API, use `profile` from a [function export](#function-export). With an object export or `$WHERRY_PROFILE`, run each profile in a separate process. `WHERRY_PROFILE` is shared by the whole process and Node.js caches the config file, so a build could otherwise use the wrong profile.

### Function export

Export a function to use the profile name or values from `.env.<profile>`:

```js
/** @type {import("wherry").ConfigFunction} */
export default ({profile, env}) => {
    if (!env.HEALTH_URL) {
        throw new Error(`HEALTH_URL is missing in .env.${profile}`);
    }
    return {
        source: "./dist",
        build: `npm run build:${profile}`,
        health: {command: `curl -fsS --max-time 5 '${env.HEALTH_URL}'`},
    };
};
```

| Argument | Value |
| --- | --- |
| `profile` | Profile name |
| `env` | All values from `.env.<profile>`, as strings. Shell variables are not included |

The function must return the config object and may be `async`. If it throws, wherry stops before it runs anything.

A missing key is `undefined`, so check the ones you need. Values you put in `build`, `after`, or `health.command` become part of that command. Avoid secrets there: terminal output is not masked, and local logs mask [only some keys](#log).

## Editor completion

Point `$schema` at the schema inside the installed package, relative to the config file. From `deploy/`, start the path with `../`.

```json
{
    "$schema": "./node_modules/wherry/schemas/wherry.schema.json",
    "source": "./dist"
}
```

## Validation errors

wherry validates the config and `.env.<profile>` before it runs anything, and stops with exit code 1 on an invalid value. Unknown keys, such as `health.timout`, also stop it. `wherry doctor <profile>` runs the same validation.
