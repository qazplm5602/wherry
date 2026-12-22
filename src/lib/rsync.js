import {resolve} from "node:path";
import {runLocal} from "./exec.js";
import {buildRsyncSsh} from "./ssh.js";

// openrsync rejects -s, so remote paths are escaped here; rsync 3.2.4+ escapes them itself
const REMOTE_ESCAPE_MINIMUM_VERSION = {major: 3, minor: 2, patch: 4};
const VERSION_PATTERN = /rsync\s+version\s+(\d+)\.(\d+)\.(\d+)/;
// Bytes >= 0x80 are never shell metacharacters, so non-ASCII (including surrogate pairs) stays as-is
const SHELL_UNSAFE_CHARACTER_PATTERN = /[^A-Za-z0-9_\-./:@%+,=\u0080-\u{10FFFF}]/gu;

function isVersionAtLeast(version, minimum) {
    if (version.major !== minimum.major) {
        return version.major > minimum.major;
    }
    if (version.minor !== minimum.minor) {
        return version.minor > minimum.minor;
    }
    return version.patch >= minimum.patch;
}

export function hasRsyncRemoteEscaping(versionOutput) {
    const match = VERSION_PATTERN.exec(versionOutput);
    if (match === null || versionOutput.includes("openrsync")) {
        return false;
    }
    const [major, minor, patch] = match.slice(1).map(Number);
    return isVersionAtLeast({major, minor, patch}, REMOTE_ESCAPE_MINIMUM_VERSION);
}

export async function detectRsyncRemoteEscaping(ctx) {
    const result = await runLocal(ctx, "rsync", ["--version"]);
    return result.code === 0 && hasRsyncRemoteEscaping(result.output);
}

export function escapeRemotePath(remotePath) {
    return remotePath.replace(SHELL_UNSAFE_CHARACTER_PATTERN, "\\$&");
}

function buildIgnoreArgs(ctx) {
    const ignore = ctx.config.ignore;
    if (typeof ignore === "string") {
        return [`--exclude-from=${resolve(ctx.config.root, ignore)}`];
    }
    if (Array.isArray(ignore)) {
        return ignore.map(pattern => `--exclude=${pattern}`);
    }
    return [];
}

export function buildRsyncArgs(ctx, {dryRun, rsyncEscapes}) {
    const {artifact, config} = ctx;
    const rsyncSshCommand = buildRsyncSsh(config.ssh);
    const remotePath = rsyncEscapes ? config.target : escapeRemotePath(config.target);
    const remoteTarget = `${config.ssh.host}:${remotePath}.tmp`;
    const dryRunArgs = dryRun ? ["--dry-run"] : [];

    if (artifact.kind === "dir") {
        // Not --link-dest: the chmod after upload would reach the live files through shared inodes
        const copyDestinationArgs = ctx.server?.targetKind === "dir" ? [`--copy-dest=${remotePath}`] : [];
        return ["-rlv", "--checksum", ...dryRunArgs, ...copyDestinationArgs, ...buildIgnoreArgs(ctx), "-e", rsyncSshCommand, "--", `${artifact.path}/`, `${remoteTarget}/`];
    }
    return ["-lv", "--checksum", ...dryRunArgs, "-e", rsyncSshCommand, "--", artifact.path, remoteTarget];
}
