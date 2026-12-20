import assert from "node:assert/strict";
import {chmodSync, mkdtempSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {test} from "node:test";
import {createTranslator} from "../src/lib/i18n.js";
import {
    REMOTE_PROBE_SCRIPT,
    doctorConfigStep,
    doctorGitStep,
    doctorNodeStep,
    doctorRemotePathsStep,
    doctorRemoteRsyncStep,
    doctorRemoteStateStep,
    doctorRsyncStep,
    parseRemoteCheck,
} from "../src/steps/doctor.js";

const en = createTranslator("en");

function createReport() {
    const summary = [];
    const warnings = [];
    return {
        summaryLines: summary,
        warningLines: warnings,
        summary(parts) {
            summary.push(...parts);
        },
        detail() {},
        details() {},
        warn(line, level = "warning") {
            warnings.push({line, level});
        },
    };
}

function createFakeBinDir(scripts) {
    const dir = mkdtempSync(join(tmpdir(), "wherry-doctor-bin-"));
    for (const [name, content] of Object.entries(scripts)) {
        const scriptPath = join(dir, name);
        writeFileSync(scriptPath, `#!/bin/sh\n${content}\n`);
        chmodSync(scriptPath, 0o755);
    }
    return dir;
}

async function runWithPath(pathValue, action) {
    const original = process.env.PATH;
    process.env.PATH = pathValue;
    try {
        return await action();
    } finally {
        process.env.PATH = original;
    }
}

test("doctorNodeStep passes on current Node >= 22", () => {
    const report = createReport();
    doctorNodeStep.run({t: en}, report);
    assert.deepEqual(report.summaryLines, [`v${process.versions.node}`]);
});

test("doctorConfigStep loads valid config and fails on invalid profile", async () => {
    const cwd = mkdtempSync(join(tmpdir(), "wherry-doctor-cfg-"));
    writeFileSync(join(cwd, "wherry.config.json"), JSON.stringify({source: "dist"}));
    writeFileSync(join(cwd, ".env.prod"), "SSH_HOST=example.com\nTARGET_PATH=/srv/app\nBACKUP_DIR=/srv/backups\n");

    const okCtx = {t: en, locale: "en", cwd, profile: "prod"};
    const okReport = createReport();
    await doctorConfigStep.run(okCtx, okReport);
    assert.equal(okCtx.config.target, "/srv/app");
    assert.deepEqual(okReport.summaryLines, ["wherry.config.json", "/srv/app"]);

    const failCtx = {t: en, locale: "en", cwd, profile: "missing"};
    await assert.rejects(doctorConfigStep.run(failCtx, createReport()), error => error.kind === "abort");
});

test("local checks distinguish missing binary from non-zero exit code", async () => {
    const emptyBin = createFakeBinDir({});
    await runWithPath(emptyBin, async () => {
        const warnReport = createReport();
        const warnResult = await doctorGitStep.run({t: en, abortController: new AbortController()}, warnReport);
        assert.deepEqual(warnResult, {status: "warn"});
        assert.equal(warnReport.warningLines.length, 1);

        await assert.rejects(
            doctorGitStep.run({t: en, config: {git: {branch: "main"}}, abortController: new AbortController()}, createReport()),
            error => error.summary === "git is not installed",
        );

        await assert.rejects(
            doctorRsyncStep.run({t: en, abortController: new AbortController()}, createReport()),
            error => error.summary === "rsync is not installed",
        );
    });

    const failingBin = createFakeBinDir({
        git: "echo boom >&2\nexit 2",
        rsync: "echo broken >&2\nexit 3",
    });
    await runWithPath(failingBin, async () => {
        await assert.rejects(
            doctorGitStep.run({t: en, config: {git: {branch: "main"}}, abortController: new AbortController()}, createReport()),
            error => /exit code 2/.test(error.summary),
        );
        await assert.rejects(
            doctorRsyncStep.run({t: en, abortController: new AbortController()}, createReport()),
            error => /exit code 3/.test(error.summary),
        );
    });
});

test("parseRemoteCheck parses clean and missing remote outputs", () => {
    const clean = parseRemoteCheck([
        "RSYNC_EXISTS=1",
        "RSYNC_VERSION=rsync  version 3.2.7  protocol version 32",
        "PARENT_EXISTS=1",
        "PARENT_WRITABLE=1",
        "BACKUP_EXISTS=1",
        "BACKUP_WRITABLE=1",
        "TARGET_EXISTS=1",
        "TARGET_KIND=dir",
        "LOCK_EXISTS=1",
        "LOCK_INFO=2026-12-20T00:00:00Z prod deploy",
        "TMP_EXISTS=0",
        "OLD_EXISTS=0",
        "FREE_KB=2097152",
    ].join("\n"));
    assert.deepEqual(clean, {
        rsyncExists: true,
        rsyncVersion: "rsync  version 3.2.7  protocol version 32",
        parentExists: true,
        parentWritable: true,
        backupExists: true,
        backupWritable: true,
        targetExists: true,
        targetKind: "dir",
        lockExists: true,
        lockInfo: "2026-12-20T00:00:00Z prod deploy",
        tempExists: false,
        oldExists: false,
        freeKb: 2097152,
    });

    const empty = parseRemoteCheck("RSYNC_EXISTS=0\nFREE_KB=not-a-number\n");
    assert.equal(empty.rsyncExists, false);
    assert.equal(empty.freeKb, null);
    assert.equal(empty.targetKind, null);
    assert.equal(empty.lockInfo, null);
});

test("remote steps evaluate rsync, paths, type mismatch, broken swap, leftovers, and clean state", () => {
    const baseConfig = {
        type: "dir",
        target: "/srv/app",
        backup: {dir: "/srv/backups", keep: 5},
        ssh: {host: "example.com", port: null, key: null},
    };

    assert.throws(
        () => doctorRemoteRsyncStep.run({t: en, config: baseConfig, remoteCheck: {rsyncExists: false}}, createReport()),
        error => error.summary === "rsync is not installed on the server",
    );

    assert.throws(
        () => doctorRemotePathsStep.run({
            t: en,
            config: baseConfig,
            remoteCheck: {parentExists: false, parentWritable: false, backupExists: true, backupWritable: false, targetExists: false, targetKind: null},
        }, createReport()),
        error => error.details.length === 2,
    );

    const mismatchReport = createReport();
    const mismatchResult = doctorRemotePathsStep.run({
        t: en,
        config: baseConfig,
        remoteCheck: {parentExists: true, parentWritable: true, backupExists: true, backupWritable: true, targetExists: true, targetKind: "file"},
    }, mismatchReport);
    assert.deepEqual(mismatchResult, {status: "warn"});
    assert.match(mismatchReport.warningLines[0].line, /dir.*file/);

    assert.throws(
        () => doctorRemoteStateStep.run({
            t: en,
            config: baseConfig,
            remoteCheck: {targetExists: false, oldExists: true, tempExists: false, lockExists: false, lockInfo: null, freeKb: null},
        }, createReport()),
        error => error.commands.length === 1 && /mv/.test(error.commands[0]),
    );

    const lockReport = createReport();
    const lockResult = doctorRemoteStateStep.run({
        t: en,
        config: baseConfig,
        remoteCheck: {targetExists: true, oldExists: true, tempExists: true, lockExists: true, lockInfo: "prod deploy", freeKb: 1024},
    }, lockReport);
    assert.deepEqual(lockResult, {status: "warn"});
    assert.ok(lockReport.warningLines.some(entry => entry.line.includes("prod deploy")));
    assert.ok(lockReport.warningLines.some(entry => entry.line.includes("'rm' '-rf'")));
    assert.ok(lockReport.warningLines.some(entry => entry.line.includes("/srv/app.tmp")));
    assert.ok(lockReport.warningLines.some(entry => entry.line.includes("/srv/app.old")));

    const cleanReport = createReport();
    doctorRemoteStateStep.run({
        t: en,
        config: baseConfig,
        remoteCheck: {targetExists: true, oldExists: false, tempExists: false, lockExists: false, lockInfo: null, freeKb: 2097152},
    }, cleanReport);
    assert.deepEqual(cleanReport.summaryLines, ["Clean", "2.0 GB free"]);
});

test("REMOTE_PROBE_SCRIPT is strictly read-only and uses set -u without set -e", () => {
    assert.match(REMOTE_PROBE_SCRIPT, /^set -u\b/);
    assert.doesNotMatch(REMOTE_PROBE_SCRIPT, /\bset\s+-[a-z]*e/);
    assert.doesNotMatch(REMOTE_PROBE_SCRIPT, /\b(mkdir|rm|mv|cp|touch|chmod|chown|tee)\b/);
    const withoutDevNull = REMOTE_PROBE_SCRIPT
        .replaceAll("2>/dev/null", "")
        .replaceAll(">/dev/null 2>&1", "")
        .replaceAll(">/dev/null", "");
    assert.doesNotMatch(withoutDevNull, />/);
});
