import {resolveArtifact} from "../lib/artifact.js";

export const verifyArtifactStep = {
    id: "verify-artifact",
    title: "Verify artifact",
    critical: false,
    run(ctx, report) {
        const artifact = resolveArtifact(ctx.config.source, {type: ctx.config.type, t: ctx.t});
        ctx.artifact = artifact;
        report.summary([ctx.t(artifact.kind === "dir" ? "artifact.dir" : "artifact.file", {path: artifact.path})]);
    },
};
