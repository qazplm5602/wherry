import {runLocal} from "../lib/exec.js";
import {StepStop} from "../lib/stop.js";

export const buildStep = {
    id: "build",
    title: "Build",
    critical: false,
    skip: ctx => !ctx.config.build,
    async run(ctx, report) {
        const result = await runLocal(ctx, "sh", ["-c", ctx.config.build], {
            cwd: ctx.config.root,
            onLine: line => report.detail(line),
        });
        if (result.code !== 0) {
            throw new StepStop({
                kind: "fail",
                summary: ctx.t("build.failed", {code: result.code}),
                details: result.output.split("\n").filter(line => line.trim() !== "").slice(-5),
            });
        }
    },
};
