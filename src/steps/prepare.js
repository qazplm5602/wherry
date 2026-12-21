import {dirname} from "node:path/posix";
import {buildVars, formatSshCommand, parseServerOutput, requireFinished, runServerScript} from "../lib/ssh.js";
import {StepStop} from "../lib/stop.js";

function getLockPaths(ctx) {
    const parent = dirname(ctx.config.target);
    return {parent, lockDir: `${parent}/wherry.lock`};
}

function buildUnlockCommand(ctx) {
    return formatSshCommand(ctx.config.ssh, ["rm", "-rf", "--", getLockPaths(ctx).lockDir]);
}

function describeKind(kind) {
    return kind === "dir" || kind === "file" ? kind : "none";
}

function checkTypeMatch(ctx, targetExists, targetKind) {
    if (ctx.artifact && targetExists && targetKind !== ctx.artifact.kind) {
        throw new StepStop({
            kind: "abort",
            summary: ctx.t("prepare.typeMismatch", {local: ctx.artifact.kind, remote: targetKind}),
            details: [ctx.config.target],
        });
    }
}


const STATE_SCRIPT = `if [ -e "$TARGET" ]; then
    echo "TARGET_EXISTS=1"
    if [ -d "$TARGET" ]; then echo "TARGET_KIND=dir"; else echo "TARGET_KIND=file"; fi
else
    echo "TARGET_EXISTS=0"
fi
`;

const PREPARE_SCRIPT = `set -u
if [ ! -d "$PARENT_DIR" ]; then
    echo "ERR=parent"
    exit 0
fi
if [ "$NEED_RSYNC" = 1 ] && ! command -v rsync >/dev/null 2>&1; then
    echo "ERR=rsync"
    exit 0
fi
if ! mkdir -- "$LOCK_DIR" 2>/dev/null; then
    echo "ERR=locked"
    exit 0
fi
echo "LOCK=1"
echo "$INFO" > "$LOCK_DIR/info"
if [ ! -e "$TARGET" ] && [ -e "$TARGET.old" ]; then
    mv -- "$TARGET.old" "$TARGET"
    echo "RECOVERED=$?"
fi
rm -rf -- "$TARGET.tmp" "$TARGET.old"
${STATE_SCRIPT}`;

const RELEASE_SCRIPT = `set -u
if [ -n "$LOG_PATH" ]; then
    if ! printf '%s\n' "$LINE" >> "$LOG_PATH"; then
        echo "LOG_WRITE=failed"
    fi
fi
rm -rf -- "$LOCK_DIR"
`;

export function createReleaseScript(ctx, result) {
    const line = `${new Date().toISOString()} ${ctx.profile ?? ""} ${ctx.command ?? ""} ${result} ${ctx.config.target}`;
    const vars = buildVars({LOCK_DIR: getLockPaths(ctx).lockDir, LOG_PATH: ctx.config.log.remotePath ?? "", LINE: line});
    return `${vars}\n${RELEASE_SCRIPT}`;
}

const INSPECT_SCRIPT = `set -u
if [ ! -d "$PARENT_DIR" ]; then
    echo "ERR=parent"
    exit 0
fi
if [ -e "$LOCK_DIR" ]; then
    echo "ERR=locked"
    exit 0
fi
${STATE_SCRIPT}`;

export const prepareStep = {
    id: "prepare",
    title: "Prepare",
    critical: false,
    async run(ctx, report) {
        const {parent, lockDir} = getLockPaths(ctx);
        const target = ctx.config.target;
        const needRsync = ctx.command === "deploy";
        const info = `${new Date().toISOString()} ${ctx.profile ?? ""} ${ctx.command ?? ""}`;

        const vars = buildVars({PARENT_DIR: parent, LOCK_DIR: lockDir, TARGET: target, INFO: info, NEED_RSYNC: needRsync ? "1" : "0"});
        const script = `${vars}\n${PREPARE_SCRIPT}`;

        const result = await runServerScript(ctx, script);
        if (parseServerOutput(result.stdout).get("LOCK") === "1") {
            ctx.server = {lockHeld: true, targetExists: false, targetKind: null};
        }
        requireFinished(ctx, result);
        const output = parseServerOutput(result.stdout);

        const error = output.get("ERR");
        if (error === "parent") {
            throw new StepStop({kind: "abort", summary: ctx.t("prepare.noParent"), details: [parent]});
        }
        if (error === "rsync") {
            throw new StepStop({kind: "abort", summary: ctx.t("prepare.noRsync"), next: ctx.t("prepare.installRsync")});
        }
        if (error === "locked") {
            throw new StepStop({
                kind: "abort",
                summary: ctx.t("prepare.locked"),
                next: ctx.t("prepare.unlockHint"),
                commands: [buildUnlockCommand(ctx)],
            });
        }
        if (result.code !== 0) {
            throw new StepStop({kind: "fail", summary: ctx.t("prepare.failed", {code: result.code})});
        }

        const targetExists = output.get("TARGET_EXISTS") === "1";
        const targetKind = targetExists ? output.get("TARGET_KIND") : null;
        ctx.server = {lockHeld: true, targetExists, targetKind};

        if (output.get("RECOVERED") !== undefined) {
            report.warn(ctx.t("prepare.recovered"));
        }
        checkTypeMatch(ctx, targetExists, targetKind);
        report.summary([ctx.t("prepare.targetState", {state: describeKind(targetKind)})]);
    },
    async onFinish(ctx, outcome) {
        if (!ctx.server?.lockHeld) {
            return undefined;
        }
        const unlockCommand = buildUnlockCommand(ctx);

        if (outcome.stop?.kind === "unknown") {
            return {commands: [unlockCommand]};
        }

        const result = outcome.ok ? "ok" : (outcome.stop?.kind ?? "fail");
        const releaseResult = await runServerScript(ctx, createReleaseScript(ctx, result), {detached: true});
        if (!releaseResult.finished || releaseResult.code !== 0) {
            return {commands: [unlockCommand], warnings: [ctx.t("prepare.unlockFailed")]};
        }
        ctx.server.lockHeld = false;
        if (parseServerOutput(releaseResult.stdout).get("LOG_WRITE") === "failed") {
            return {warnings: [ctx.t("prepare.logWriteFailed")]};
        }
        return undefined;
    },
};

export const inspectStep = {
    id: "prepare",
    title: "Prepare",
    critical: false,
    async run(ctx, report) {
        const {parent, lockDir} = getLockPaths(ctx);
        const vars = buildVars({PARENT_DIR: parent, LOCK_DIR: lockDir, TARGET: ctx.config.target});
        const script = `${vars}\n${INSPECT_SCRIPT}`;
        const result = await runServerScript(ctx, script);
        requireFinished(ctx, result);
        const output = parseServerOutput(result.stdout);

        if (output.get("ERR") === "parent") {
            throw new StepStop({kind: "abort", summary: ctx.t("prepare.noParent"), details: [parent]});
        }
        if (output.get("ERR") === "locked") {
            throw new StepStop({kind: "abort", summary: ctx.t("prepare.locked"), next: ctx.t("prepare.unlockHint")});
        }
        const targetExists = output.get("TARGET_EXISTS") === "1";
        const targetKind = targetExists ? output.get("TARGET_KIND") : null;
        checkTypeMatch(ctx, targetExists, targetKind);
        ctx.server = {lockHeld: false, targetExists, targetKind};
        report.summary([ctx.t("prepare.targetState", {state: describeKind(targetKind)})]);
    },
};
