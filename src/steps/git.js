import {gitOutput} from "../lib/git.js";
import {StepStop} from "../lib/stop.js";

async function inspectGit(ctx, report, {dryRun}) {
    const expected = ctx.config.git.branch;

    const branch = await gitOutput(ctx, ["rev-parse", "--abbrev-ref", "HEAD"]);
    if (branch !== expected) {
        throw new StepStop({
            kind: "abort",
            summary: ctx.t("git.wrongBranch", {expected, actual: branch}),
            next: ctx.t("git.checkoutBranch", {branch: expected}),
        });
    }

    const status = await gitOutput(ctx, ["status", "--porcelain"]);
    if (status !== "") {
        throw new StepStop({
            kind: "abort",
            summary: ctx.t("git.dirty"),
            details: status.split("\n").slice(0, 5),
            next: ctx.t("git.commitOrStash"),
        });
    }

    await gitOutput(ctx, ["fetch", "origin"]);
    const counts = await gitOutput(ctx, ["rev-list", "--left-right", "--count", `HEAD...origin/${expected}`]);
    const [ahead, behind] = counts.split(/\s+/).map(Number);

    if (ahead > 0) {
        throw new StepStop({
            kind: "abort",
            summary: ctx.t("git.ahead", {count: ahead}),
            next: ctx.t("git.pushFirst"),
        });
    }

    if (behind > 0) {
        if (dryRun) {
            report.warn(ctx.t("git.behindDryRun", {count: behind}));
        } else {
            await gitOutput(ctx, ["pull", "--ff-only", "origin", expected]);
            report.sub(ctx.t("git.pulled", {count: behind}));
        }
    }

    const commit = await gitOutput(ctx, ["rev-parse", "--short", "HEAD"]);
    ctx.git = {branch, commit, ahead, behind};
    report.summary([`${branch}@${commit}`]);
}

export const gitStep = {
    id: "git",
    title: "Git",
    critical: false,
    skip: ctx => !ctx.config.git?.branch,
    run(ctx, report) {
        return inspectGit(ctx, report, {dryRun: false});
    },
};

export const gitDryRunStep = {
    id: "git",
    title: "Git",
    critical: false,
    skip: ctx => !ctx.config.git?.branch,
    run(ctx, report) {
        return inspectGit(ctx, report, {dryRun: true});
    },
};
