import {resolve} from "node:path";
import {runLocal} from "../lib/exec.js";
import {buildRsyncSsh, buildVars, requireFinished, runServerScript} from "../lib/ssh.js";
import {StepStop} from "../lib/stop.js";

const UPLOAD_DIR_SCRIPT = `set -u
find -- "$TMP" -type d -exec chmod 755 {} +
rc=$?
find -- "$TMP" -type f -exec chmod 644 {} +
rc2=$?; [ $rc -eq 0 ] && rc=$rc2
exit $rc
`;

const UPLOAD_FILE_SCRIPT = `set -u
chmod 644 -- "$TMP"
rc=$?
exit $rc
`;

function buildIgnoreArgs(ctx) {
    const ignore = ctx.config.ignore;
    if (typeof ignore === "string") {
        return [`--exclude-from=${resolve(ctx.configDir, ignore)}`];
    }
    if (Array.isArray(ignore)) {
        return ignore.map(pattern => `--exclude=${pattern}`);
    }
    return [];
}

export function buildRsyncArgs(ctx, {dryRun}) {
    const {artifact, config} = ctx;
    const rsyncSshCommand = buildRsyncSsh(config.ssh);
    const remoteTarget = `${config.ssh.host}:${config.target}.tmp`;
    const dryRunArgs = dryRun ? ["--dry-run"] : [];

    if (artifact.kind === "dir") {
        const linkDest = ctx.server?.targetKind === "dir" ? [`--link-dest=${config.target}`] : [];
        return ["-rlvs", "--checksum", ...dryRunArgs, ...linkDest, ...buildIgnoreArgs(ctx), "-e", rsyncSshCommand, "--", `${artifact.path}/`, `${remoteTarget}/`];
    }
    return ["-lvs", "--checksum", ...dryRunArgs, "-e", rsyncSshCommand, "--", artifact.path, remoteTarget];
}

async function runRsync(ctx, report, {dryRun}) {
    let count = 0;
    const result = await runLocal(ctx, "rsync", buildRsyncArgs(ctx, {dryRun}), {
        onLine: line => {
            count += 1;
            report.detail(line);
        },
    });
    if (result.code !== 0) {
        throw new StepStop({
            kind: "fail",
            summary: ctx.t("upload.failed", {code: result.code}),
            details: result.output.split("\n").filter(line => line.trim() !== "").slice(-3),
        });
    }
    return count;
}

export const uploadStep = {
    id: "upload",
    title: "Upload",
    critical: false,
    async run(ctx, report) {
        await runRsync(ctx, report, {dryRun: false});

        const isDir = ctx.artifact.kind === "dir";
        const script = `${buildVars({TMP: `${ctx.config.target}.tmp`})}\n${isDir ? UPLOAD_DIR_SCRIPT : UPLOAD_FILE_SCRIPT}`;
        const result = await runServerScript(ctx, script);
        requireFinished(ctx, result);
        if (result.code !== 0) {
            throw new StepStop({kind: "fail", summary: ctx.t("upload.chmodFailed")});
        }
        report.summary([ctx.t("upload.done")]);
    },
};

export const uploadDryRunStep = {
    id: "upload",
    title: "Upload",
    critical: false,
    async run(ctx, report) {
        const count = await runRsync(ctx, report, {dryRun: true});
        report.summary([ctx.t("upload.dryRun", {count})]);
    },
};
