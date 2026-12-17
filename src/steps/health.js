import {setTimeout as sleep} from "node:timers/promises";
import {buildVars, formatSshCommand, requireFinished, runServerScript} from "../lib/ssh.js";
import {StepStop} from "../lib/stop.js";

const AUTO_ROLLBACK_SCRIPT = `set -u
rm -rf -- "$TMP"
cp -a -- "$BACKUP_DIR/$BACKUP_NAME" "$TMP"
if [ $? -ne 0 ] || [ ! -e "$TMP" ]; then
    echo "ERR=copy"
    exit 0
fi

if [ -e "$TARGET" ]; then
    mv -- "$TARGET" "$OLD"
    if [ $? -ne 0 ]; then
        echo "ERR=moveold"
        exit 0
    fi
fi

mv -- "$TMP" "$TARGET"
if [ $? -ne 0 ]; then
    if [ -e "$OLD" ]; then
        mv -- "$OLD" "$TARGET"
        if [ $? -ne 0 ]; then
            echo "ERR=restore_failed"
            exit 0
        fi
    fi
    echo "ERR=swap"
    exit 0
fi

rm -rf -- "$OLD"
echo "OK=1"
exit 0
`;

async function checkOnce(ctx) {
    const result = await runServerScript(ctx, `set -u\n${ctx.config.health.command}`);
    return result.finished && result.code === 0;
}

async function waitHealthy(ctx, report) {
    const {timeout, interval} = ctx.config.health;
    const deadline = Date.now() + timeout * 1000;
    const signal = ctx.abortController?.signal;
    let attempt = 0;

    while (!signal?.aborted) {
        attempt += 1;
        report.detail(ctx.t("health.checking", {attempt}));
        if (await checkOnce(ctx)) {
            return true;
        }
        if (Date.now() + interval * 1000 > deadline) {
            return false;
        }
        try {
            await sleep(interval * 1000, undefined, {signal});
        } catch {
            return false;
        }
    }
    return false;
}

async function runAutoRollback(ctx) {
    const target = ctx.config.target;
    const vars = buildVars({
        TARGET: target,
        TMP: `${target}.tmp`,
        OLD: `${target}.old`,
        BACKUP_DIR: ctx.config.backup.dir,
        BACKUP_NAME: ctx.backupName,
    });
    const script = `${vars}\n${AUTO_ROLLBACK_SCRIPT}`;
    const swapResult = await runServerScript(ctx, script, {detached: true});
    requireFinished(ctx, swapResult, {critical: true});
    if (swapResult.stdout.includes("ERR=restore_failed")) {
        return "restore_failed";
    }
    if (!swapResult.stdout.includes("OK=1")) {
        return "failed";
    }
    if (ctx.config.after) {
        const afterResult = await runServerScript(ctx, `set -u\n${ctx.config.after}`, {detached: true});
        requireFinished(ctx, afterResult, {critical: true});
        return afterResult.code === 0 ? "ok" : "failed";
    }
    return "ok";
}

export const healthStep = {
    id: "health",
    title: "Health check",
    critical: false,
    skip: ctx => !ctx.config.health,
    async run(ctx, report) {
        if (await waitHealthy(ctx, report)) {
            report.summary([ctx.t("health.ok")]);
            return;
        }
        if (ctx.abortController?.signal?.aborted) {
            throw new StepStop({kind: "abort", summary: ctx.t("runner.interrupted"), next: ctx.t("runner.interruptedNext")});
        }

        if (!(ctx.config.health.autoRollback && ctx.command === "deploy" && ctx.backupName)) {
            throw new StepStop({kind: "fail", summary: ctx.t("health.failed", {timeout: ctx.config.health.timeout})});
        }

        report.warn(ctx.t("health.rollingBack", {name: ctx.backupName}));
        const target = ctx.config.target;
        const recovery = formatSshCommand(ctx.config.ssh, [
            "cp", "-a", "--", `${ctx.config.backup.dir}/${ctx.backupName}`, `${target}.tmp`,
        ]);
        let rollbackStatus;
        try {
            rollbackStatus = await runAutoRollback(ctx);
        } catch (error) {
            if (error instanceof StepStop && error.kind === "unknown") {
                throw error;
            }
            rollbackStatus = "failed";
        }
        if (rollbackStatus === "ok") {
            throw new StepStop({kind: "fail", summary: ctx.t("health.rolledBack", {name: ctx.backupName})});
        }
        throw new StepStop({
            kind: "fail",
            summary: ctx.t("health.rollbackFailed"),
            next: ctx.t("health.manualRecover", {name: ctx.backupName}),
            commands: rollbackStatus === "restore_failed"
                ? [formatSshCommand(ctx.config.ssh, ["mv", "--", `${target}.old`, target]), recovery]
                : [recovery],
        });
    },
};
