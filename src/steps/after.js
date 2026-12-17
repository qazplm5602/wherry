import {requireFinished, runServerScript} from "../lib/ssh.js";
import {StepStop} from "../lib/stop.js";

export const afterStep = {
    id: "after",
    title: "After",
    critical: true,
    skip: ctx => !ctx.config.after,
    async run(ctx, report) {
        const result = await runServerScript(ctx, `set -u\n${ctx.config.after}`, {
            detached: true,
            onLine: line => report.detail(line),
        });
        requireFinished(ctx, result, {critical: true});
        if (result.code !== 0) {
            throw new StepStop({
                kind: "fail",
                summary: ctx.t("after.failed", {code: result.code}),
                details: result.stdout.split("\n").filter(line => line.trim() !== "").slice(-5),
            });
        }
    },
};
