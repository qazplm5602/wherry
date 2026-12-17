import {pickRollbackTarget} from "./backups.js";
import {readGitOutput} from "./git.js";

export async function preparePreflight(ctx) {
    const rows = [
        {label: ctx.t("preflight.profile"), parts: [{text: ctx.profile, tone: "boldRed"}]},
        {label: ctx.t("preflight.target"), parts: [{text: ctx.config.target, tone: "yellow"}]},
        {
            label: ctx.t("preflight.backup"),
            parts: [ctx.t("preflight.backupValue", {dir: ctx.config.backup.dir, keep: ctx.config.backup.keep})],
        },
    ];

    if (ctx.command === "rollback") {
        // Read-only lookup; the find-backup step re-checks it before touching the server
        ctx.rollbackTarget = await pickRollbackTarget(ctx, ctx.targetBackup);
        const row = {label: ctx.t("preflight.rollback"), parts: [{text: ctx.rollbackTarget.name, tone: "boldCyan"}]};
        if (ctx.rollbackTarget.ageText) {
            row.extra = [[{text: ctx.rollbackTarget.ageText, tone: "gray"}]];
        }
        rows.push(row);
    } else if (ctx.command === "deploy" && ctx.config.git?.branch) {
        const branch = await readGitOutput(ctx, ["rev-parse", "--abbrev-ref", "HEAD"]);
        const commit = await readGitOutput(ctx, ["log", "-1", "--oneline"]);
        rows.push({label: ctx.t("preflight.git"), parts: [branch], extra: [[{text: commit, tone: "gray"}]]});
    }

    return {rows, prompt: [ctx.t("preflight.prompt", {profile: ctx.profile})]};
}
