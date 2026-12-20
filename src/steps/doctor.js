import {basename} from "node:path";
import {dirname} from "node:path/posix";
import packageManifest from "../../package.json" with {type: "json"};
import {loadConfig} from "../config/load.js";
import {runLocal, tailLines} from "../lib/exec.js";
import {buildVars, formatSshCommand, parseServerOutput, requireFinished, runServerScript} from "../lib/ssh.js";
import {StepStop} from "../lib/stop.js";

export const REMOTE_PROBE_SCRIPT = `set -u
if command -v rsync >/dev/null 2>&1; then
    echo "RSYNC_EXISTS=1"
    RSYNC_LINE=$(rsync --version 2>/dev/null | head -n 1)
    echo "RSYNC_VERSION=$RSYNC_LINE"
else
    echo "RSYNC_EXISTS=0"
fi
if [ -d "$PARENT_DIR" ]; then
    echo "PARENT_EXISTS=1"
    if [ -w "$PARENT_DIR" ]; then echo "PARENT_WRITABLE=1"; else echo "PARENT_WRITABLE=0"; fi
    if [ -e "$TARGET" ]; then
        echo "TARGET_EXISTS=1"
        if [ -d "$TARGET" ]; then echo "TARGET_KIND=dir"; else echo "TARGET_KIND=file"; fi
    else
        echo "TARGET_EXISTS=0"
        echo "TARGET_KIND=none"
    fi
    if [ -e "$LOCK_DIR" ]; then
        echo "LOCK_EXISTS=1"
        LOCK_INFO=$(head -c 200 "$LOCK_DIR/info" 2>/dev/null | tr '\\n\\r' '  ')
        echo "LOCK_INFO=$LOCK_INFO"
    else
        echo "LOCK_EXISTS=0"
    fi
    if [ -e "$TARGET.tmp" ]; then echo "TMP_EXISTS=1"; else echo "TMP_EXISTS=0"; fi
    if [ -e "$TARGET.old" ]; then echo "OLD_EXISTS=1"; else echo "OLD_EXISTS=0"; fi
    FREE_KB=$(df -Pk "$PARENT_DIR" 2>/dev/null | awk 'NR==2{print $4}')
    echo "FREE_KB=$FREE_KB"
else
    echo "PARENT_EXISTS=0"
    echo "PARENT_WRITABLE=0"
    echo "TARGET_EXISTS=0"
    echo "TARGET_KIND=none"
    echo "LOCK_EXISTS=0"
    echo "TMP_EXISTS=0"
    echo "OLD_EXISTS=0"
    echo "FREE_KB="
fi
if [ -d "$BACKUP_DIR" ]; then
    echo "BACKUP_EXISTS=1"
    if [ -w "$BACKUP_DIR" ]; then echo "BACKUP_WRITABLE=1"; else echo "BACKUP_WRITABLE=0"; fi
else
    echo "BACKUP_EXISTS=0"
    echo "BACKUP_WRITABLE=0"
fi
`;

function parseMinNodeMajor() {
    const match = /(\d+)/.exec(packageManifest.engines?.node ?? "");
    return match ? Number(match[1]) : 22;
}

function readFirstLine(text) {
    return text.split(/\r?\n/).map(line => line.trim()).find(Boolean) ?? "";
}

function parseGitVersion(output) {
    const match = /git version\s+([^\s]+)/i.exec(output);
    return match ? match[1] : readFirstLine(output);
}

function parseSshVersion(output) {
    const match = /(OpenSSH[^\r\n,]*)/i.exec(output);
    return match ? match[1].trim() : readFirstLine(output);
}

function parseRsyncVersion(output) {
    const firstLine = readFirstLine(output);
    if (/openrsync/i.test(firstLine)) {
        return "openrsync";
    }
    const match = /rsync\s+version\s+([^\s]+)/i.exec(firstLine);
    return match ? match[1] : firstLine;
}

function formatFreeSpace(freeKb) {
    if (freeKb === null) {
        return null;
    }
    if (freeKb >= 1024 * 1024) {
        return `${(freeKb / (1024 * 1024)).toFixed(1)} GB`;
    }
    if (freeKb >= 1024) {
        return `${Math.round(freeKb / 1024)} MB`;
    }
    return `${freeKb} KB`;
}

async function runDoctorLocal(ctx, command, args) {
    const result = await runLocal(ctx, command, args, {cwd: ctx.cwd});
    // AbortError settles as code 127 in runLocal; rethrow so runner treats it as SIGINT.
    if (ctx.abortController?.signal?.aborted) {
        throw new StepStop({kind: "abort", summary: ctx.t("runner.interrupted")});
    }
    return result;
}

function formatSshFailureHint(stderr, t) {
    if (/Host key verification failed/i.test(stderr)) {
        return t("doctor.sshHostKeyHint");
    }
    if (/Permission denied/i.test(stderr)) {
        return t("doctor.sshAuthHint");
    }
    if (/(bash|base64).*(not found|no such file)/i.test(stderr) || /(not found|command not found).*(bash|base64)/i.test(stderr)) {
        return t("doctor.sshToolsHint");
    }
    return t("ssh.checkKey");
}

export function parseRemoteCheck(stdout) {
    const output = parseServerOutput(stdout);
    const rawFreeKb = (output.get("FREE_KB") ?? "").trim();
    const freeKb = /^\d+$/.test(rawFreeKb) ? Number(rawFreeKb) : null;
    const targetExists = output.get("TARGET_EXISTS") === "1";
    const rawKind = (output.get("TARGET_KIND") ?? "").trim();
    const targetKind = targetExists && (rawKind === "dir" || rawKind === "file") ? rawKind : null;
    const rsyncVersion = (output.get("RSYNC_VERSION") ?? "").trim() || null;
    const lockInfo = (output.get("LOCK_INFO") ?? "").trim() || null;

    return {
        rsyncExists: output.get("RSYNC_EXISTS") === "1",
        rsyncVersion,
        parentExists: output.get("PARENT_EXISTS") === "1",
        parentWritable: output.get("PARENT_WRITABLE") === "1",
        backupExists: output.get("BACKUP_EXISTS") === "1",
        backupWritable: output.get("BACKUP_WRITABLE") === "1",
        targetExists,
        targetKind,
        lockExists: output.get("LOCK_EXISTS") === "1",
        lockInfo,
        tempExists: output.get("TMP_EXISTS") === "1",
        oldExists: output.get("OLD_EXISTS") === "1",
        freeKb,
    };
}

export const doctorNodeStep = {
    id: "doctor-node",
    title: "Node.js",
    critical: false,
    run(ctx, report) {
        const version = process.versions.node;
        const major = Number(version.split(".")[0]);
        const minMajor = parseMinNodeMajor();
        const required = packageManifest.engines?.node ?? `>=${minMajor}`;

        if (major < minMajor) {
            throw new StepStop({
                kind: "fail",
                summary: ctx.t("doctor.nodeTooOld", {version, required}),
                next: ctx.t("doctor.upgradeNode", {required}),
            });
        }
        report.summary([`v${version}`]);
    },
};

export const doctorConfigStep = {
    id: "doctor-config",
    title: "Config",
    critical: false,
    async run(ctx, report) {
        const loadedConfig = await loadConfig({
            cwd: ctx.cwd,
            profile: ctx.profile,
            configPath: ctx.configPath,
            locale: ctx.locale,
        });
        Object.assign(ctx, loadedConfig);
        report.summary([basename(loadedConfig.configPath), loadedConfig.config.target]);
    },
};

export const doctorGitStep = {
    id: "doctor-git",
    title: "Git",
    critical: false,
    async run(ctx, report) {
        const gitRequired = Boolean(ctx.config?.git);
        const result = await runDoctorLocal(ctx, "git", ["--version"]);

        if (result.code === 127) {
            if (gitRequired) {
                throw new StepStop({
                    kind: "fail",
                    summary: ctx.t("doctor.gitMissing"),
                    next: ctx.t("doctor.installGit"),
                });
            }
            report.summary([ctx.t("doctor.notInstalled")]);
            report.warn(ctx.t("doctor.gitMissingWarn"));
            return {status: "warn"};
        }

        if (result.code !== 0) {
            const summary = ctx.t("doctor.commandFailed", {tool: "git", code: result.code});
            if (gitRequired) {
                throw new StepStop({kind: "fail", summary, details: tailLines(result.output, 3)});
            }
            report.summary([summary]);
            report.warn(ctx.t("doctor.gitCheckFailedWarn"));
            return {status: "warn"};
        }

        report.summary([parseGitVersion(result.output)]);
        return undefined;
    },
};

export const doctorSshStep = {
    id: "doctor-ssh",
    title: "SSH",
    critical: false,
    async run(ctx, report) {
        ctx.localSshAvailable = false;
        const result = await runDoctorLocal(ctx, "ssh", ["-V"]);

        if (result.code === 127) {
            throw new StepStop({
                kind: "fail",
                summary: ctx.t("doctor.sshMissing"),
                next: ctx.t("doctor.installSsh"),
            });
        }
        if (result.code !== 0) {
            throw new StepStop({
                kind: "fail",
                summary: ctx.t("doctor.commandFailed", {tool: "ssh", code: result.code}),
                details: tailLines(result.output, 3),
            });
        }

        ctx.localSshAvailable = true;
        report.summary([parseSshVersion(result.output)]);
    },
};

export const doctorRsyncStep = {
    id: "doctor-rsync",
    title: "rsync",
    critical: false,
    async run(ctx, report) {
        const result = await runDoctorLocal(ctx, "rsync", ["--version"]);

        if (result.code === 127) {
            throw new StepStop({
                kind: "fail",
                summary: ctx.t("doctor.rsyncMissing"),
                next: ctx.t("doctor.installRsync"),
            });
        }
        if (result.code !== 0) {
            throw new StepStop({
                kind: "fail",
                summary: ctx.t("doctor.commandFailed", {tool: "rsync", code: result.code}),
                details: tailLines(result.output, 3),
            });
        }

        report.summary([parseRsyncVersion(result.output)]);
    },
};

export const doctorRemoteSshStep = {
    id: "doctor-remote-ssh",
    title: "Remote SSH",
    critical: false,
    skip: ctx => !(ctx.remote && ctx.config && ctx.localSshAvailable),
    async run(ctx, report) {
        const target = ctx.config.target;
        const parent = dirname(target);
        const lockDir = `${parent}/wherry.lock`;
        const backupDir = ctx.config.backup.dir;
        const vars = buildVars({PARENT_DIR: parent, LOCK_DIR: lockDir, TARGET: target, BACKUP_DIR: backupDir});
        const result = await runServerScript(ctx, `${vars}\n${REMOTE_PROBE_SCRIPT}`);

        if (ctx.abortController?.signal?.aborted) {
            throw new StepStop({kind: "abort", summary: ctx.t("runner.interrupted")});
        }

        if (!result.started) {
            const sshConfig = ctx.config.ssh;
            const errorLines = result.stderr.split("\n").filter(line => line.trim() !== "");
            throw new StepStop({
                kind: "fail",
                summary: ctx.t("ssh.connectionFailed"),
                details: [sshConfig.host, ...errorLines.slice(-3)],
                next: formatSshFailureHint(result.stderr, ctx.t),
                commands: [formatSshCommand(sshConfig)],
            });
        }

        requireFinished(ctx, result);
        ctx.remoteCheck = parseRemoteCheck(result.stdout);

        const sshConfig = ctx.config.ssh;
        const endpoint = sshConfig.port ? `${sshConfig.host}:${sshConfig.port}` : sshConfig.host;
        report.summary([endpoint]);
    },
};

export const doctorRemoteRsyncStep = {
    id: "doctor-remote-rsync",
    title: "Remote rsync",
    critical: false,
    skip: ctx => !ctx.remoteCheck,
    run(ctx, report) {
        if (!ctx.remoteCheck.rsyncExists) {
            throw new StepStop({
                kind: "fail",
                summary: ctx.t("prepare.noRsync"),
                next: ctx.t("prepare.installRsync"),
            });
        }
        const version = parseRsyncVersion(ctx.remoteCheck.rsyncVersion ?? "");
        report.summary([version || ctx.t("doctor.installed")]);
    },
};

export const doctorRemotePathsStep = {
    id: "doctor-remote-paths",
    title: "Remote paths",
    critical: false,
    skip: ctx => !ctx.remoteCheck,
    run(ctx, report) {
        const parent = dirname(ctx.config.target);
        const backupDir = ctx.config.backup.dir;
        const check = ctx.remoteCheck;
        const issues = [];

        if (!check.parentExists) {
            issues.push(ctx.t("doctor.pathMissing", {path: parent}));
        } else if (!check.parentWritable) {
            issues.push(ctx.t("doctor.pathNotWritable", {path: parent}));
        }

        if (!check.backupExists) {
            issues.push(ctx.t("doctor.pathMissing", {path: backupDir}));
        } else if (!check.backupWritable) {
            issues.push(ctx.t("doctor.pathNotWritable", {path: backupDir}));
        }

        if (issues.length > 0) {
            throw new StepStop({
                kind: "fail",
                summary: ctx.t("doctor.pathsFailed", {count: issues.length}),
                details: issues,
                next: ctx.t("doctor.pathsHint"),
            });
        }

        const targetState = check.targetExists ? (check.targetKind ?? "unknown") : ctx.t("doctor.targetFirstDeploy");
        report.summary([targetState]);

        if (check.targetExists && ctx.config.type !== "auto" && check.targetKind && ctx.config.type !== check.targetKind) {
            report.warn(ctx.t("doctor.typeMismatch", {config: ctx.config.type, remote: check.targetKind}));
            return {status: "warn"};
        }
        return undefined;
    },
};

export const doctorRemoteStateStep = {
    id: "doctor-remote-state",
    title: "Remote state",
    critical: false,
    skip: ctx => !ctx.remoteCheck,
    run(ctx, report) {
        const target = ctx.config.target;
        const parent = dirname(target);
        const lockDir = `${parent}/wherry.lock`;
        const check = ctx.remoteCheck;

        if (!check.targetExists && check.oldExists) {
            const recoverCommand = formatSshCommand(ctx.config.ssh, ["mv", "--", `${target}.old`, target]);
            throw new StepStop({
                kind: "fail",
                summary: ctx.t("doctor.brokenSwap"),
                details: [`${target}.old`],
                next: ctx.t("swap.manualRecover"),
                commands: [recoverCommand],
            });
        }

        let warned = false;
        if (check.lockExists) {
            warned = true;
            const unlockCommand = formatSshCommand(ctx.config.ssh, ["rm", "-rf", "--", lockDir]);
            if (check.lockInfo) {
                report.warn(ctx.t("doctor.lockExistsInfo", {info: check.lockInfo}));
            } else {
                report.warn(ctx.t("doctor.lockExists"));
            }
            report.warn(ctx.t("doctor.unlockHint", {command: unlockCommand}));
        }
        if (check.tempExists) {
            warned = true;
            report.warn(ctx.t("doctor.leftoverFound", {path: `${target}.tmp`}));
        }
        if (check.oldExists) {
            warned = true;
            report.warn(ctx.t("doctor.leftoverFound", {path: `${target}.old`}));
        }

        if (warned) {
            report.summary([ctx.t("doctor.stateWarning")]);
            return {status: "warn"};
        }

        const freeText = formatFreeSpace(check.freeKb);
        report.summary(freeText
            ? [ctx.t("doctor.stateClean"), ctx.t("doctor.freeSpace", {space: freeText})]
            : [ctx.t("doctor.stateClean")]);
        return undefined;
    },
};
