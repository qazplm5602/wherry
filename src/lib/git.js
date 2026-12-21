import {runLocal} from "./exec.js";
import {StepStop} from "./stop.js";

export async function readGitOutput(ctx, args, {cwd = ctx.config.root} = {}) {
    const result = await runLocal(ctx, "git", args, {cwd});
    if (result.code !== 0) {
        throw new StepStop({
            kind: "fail",
            summary: ctx.t("git.commandFailed", {args: args.join(" ")}),
            details: result.output.split("\n").filter(line => line.trim() !== "").slice(-3),
        });
    }
    return result.stdout.trim();
}
