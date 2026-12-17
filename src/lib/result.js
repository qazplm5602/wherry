function getCommandLabel(ctx) {
    if (ctx.dryRun) {
        return ctx.t("result.label.dryRun");
    }
    return (ctx.command === "rollback") ? ctx.t("result.label.rollback") : ctx.t("result.label.deploy");
}

function appendFinishLines(lines, finishCommands, finishWarnings, t) {
    for (const warning of finishWarnings) {
        lines.push({label: t("result.warning"), text: warning, tone: "yellow"});
    }
    for (const command of finishCommands) {
        lines.push({label: "", text: command, tone: "command"});
    }
}

export function createCancelResult(ctx, nonInteractive) {
    const message = nonInteractive ? ctx.t("result.nonInteractive") : ctx.t("result.nothingRun");
    return {badge: `${getCommandLabel(ctx)} ${ctx.t("result.cancelled")}`, tone: "gray", message, elapsedMs: null, lines: []};
}

export function createStopResult(ctx, stop, {includeDetails = false, elapsedMs = null, finishCommands = [], finishWarnings = []} = {}) {
    const isAbort = stop.kind === "abort";
    const lines = [];

    if (includeDetails) {
        for (const detail of stop.details) {
            lines.push({label: "", text: detail, tone: "muted"});
        }
    }
    for (const command of stop.commands) {
        lines.push({label: "", text: command, tone: "command"});
    }
    appendFinishLines(lines, finishCommands, finishWarnings, ctx.t);

    return {
        badge: `${getCommandLabel(ctx)} ${isAbort ? ctx.t("result.aborted") : ctx.t("result.failed")}`,
        tone: isAbort ? "yellow" : "red",
        message: stop.next ?? stop.summary,
        elapsedMs,
        lines,
    };
}

export function createCompleteResult(ctx, elapsedMs, {finishCommands = [], finishWarnings = []} = {}) {
    const badge = `${getCommandLabel(ctx)} ${ctx.t("result.complete")}`;
    const lines = [];
    let message;

    if (ctx.dryRun) {
        message = ctx.t("result.dryRunDone");
    } else if (ctx.command === "rollback") {
        message = ctx.t("result.rolledBack", {name: ctx.rollbackTarget?.name ?? ctx.rollbackFrom ?? ""});
        lines.push({label: ctx.t("result.previousVersion"), text: ctx.backupName ?? ctx.t("result.noPrevious")});
    } else {
        const targetLabel = ctx.git ? `${ctx.git.branch}@${ctx.git.commit}` : (ctx.config?.target ?? "");
        message = ctx.t("result.deployed", {ref: targetLabel});
        if (ctx.backupName) {
            lines.push({label: ctx.t("result.previousVersion"), text: ctx.backupName});
        }
    }

    appendFinishLines(lines, finishCommands, finishWarnings, ctx.t);
    return {badge, tone: "green", message, elapsedMs, lines};
}
