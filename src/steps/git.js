import {readGitOutput} from "../lib/git.js";
import {StepStop} from "../lib/stop.js";

async function inspectGit(ctx, report, {dryRun}) {
    const expected = ctx.config.git.branch;

    const branch = await readGitOutput(ctx, ["rev-parse", "--abbrev-ref", "HEAD"]);
    if (branch !== expected) {
        throw new StepStop({
            kind: "abort",
            summary: ctx.t("git.wrongBranch", {expected, actual: branch}),
            next: ctx.t("git.checkoutBranch", {branch: expected}),
        });
    }

    const status = await readGitOutput(ctx, ["status", "--porcelain"]);
    if (status !== "") {
        throw new StepStop({
            kind: "abort",
            summary: ctx.t("git.dirty"),
            details: status.split("\n").slice(0, 5),
            next: ctx.t("git.commitOrStash"),
        });
    }

    await readGitOutput(ctx, ["fetch", "origin"]);
    const counts = await readGitOutput(ctx, ["rev-list", "--left-right", "--count", `HEAD...origin/${expected}`]);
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
            await readGitOutput(ctx, ["pull", "--ff-only", "origin", expected]);
            report.detail(ctx.t("git.pulled", {count: behind}));
        }
    }

    const commit = await readGitOutput(ctx, ["rev-parse", "--short", "HEAD"]);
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
