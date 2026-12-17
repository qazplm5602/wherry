import {existsSync, globSync, statSync} from "node:fs";
import {defaultTranslator} from "./i18n.js";
import {StepStop} from "./stop.js";

export function hasGlobMagic(pattern) {
    return /[*?[]/.test(pattern);
}

export function resolveArtifact(sourcePattern, {type = "auto", t = defaultTranslator} = {}) {
    let path = sourcePattern;

    if (!existsSync(sourcePattern) && hasGlobMagic(sourcePattern)) {
        const matches = globSync(sourcePattern).sort();
        if (matches.length === 0) {
            throw new StepStop({kind: "fail", summary: t("artifact.notFound"), details: [sourcePattern]});
        }
        if (matches.length > 1) {
            throw new StepStop({kind: "fail", summary: t("artifact.multipleMatches"), details: matches});
        }
        path = matches[0];
    } else if (!existsSync(sourcePattern)) {
        throw new StepStop({kind: "fail", summary: t("artifact.notFound"), details: [sourcePattern]});
    }

    const stat = statSync(path);
    let kind;
    if (stat.isDirectory()) {
        kind = "dir";
    } else if (stat.isFile()) {
        kind = "file";
    } else {
        throw new StepStop({kind: "fail", summary: t("artifact.unsupportedType"), details: [path]});
    }

    if (type !== "auto" && type !== kind) {
        throw new StepStop({
            kind: "fail",
            summary: t("artifact.typeMismatch", {expected: type, actual: kind}),
            details: [path],
        });
    }

    return {path, kind, size: stat.size};
}
