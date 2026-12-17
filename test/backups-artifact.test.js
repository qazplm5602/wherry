import assert from "node:assert/strict";
import {mkdirSync, mkdtempSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {test} from "node:test";
import {resolveArtifact} from "../src/lib/artifact.js";
import {computePruneList, parseBackupName, selectRollbackBackup} from "../src/lib/backups.js";

test("parseBackupName parses plain, underscored, and rollback names", () => {
    assert.deepEqual(parseBackupName("site_20261217150000"), {
        name: "site_20261217150000", prefix: "site", baseName: "site", timestamp: "20261217150000", isRollback: false,
    });
    const jar = parseBackupName("my_app.jar_20261217150000");
    assert.equal(jar.baseName, "my_app.jar");
    assert.equal(jar.isRollback, false);
    const rollback = parseBackupName("rollback_site_20261217150000");
    assert.equal(rollback.prefix, "rollback_site");
    assert.equal(rollback.baseName, "site");
    assert.equal(rollback.isRollback, true);
});

test("parseBackupName rejects invalid names", () => {
    for (const name of ["site", "site_2026", "_20261217150000", "site_2026121715000a", "site_202612171500000", "rollback__20261217150000", ""]) {
        assert.equal(parseBackupName(name), null, name);
    }
});

test("computePruneList keeps newest and ignores other prefixes", () => {
    const names = ["site_20260101000000", "site_20260103000000", "site_20260102000000", "other_20250101000000", "rollback_site_20250101000000", "junk"];
    assert.deepEqual(computePruneList(names, {prefix: "site", keep: 2}), ["site_20260101000000"]);
    assert.deepEqual(computePruneList(names, {prefix: "site", keep: 5}), []);
    assert.deepEqual(computePruneList(names, {prefix: "rollback_site", keep: 0}), ["rollback_site_20250101000000"]);
});

test("selectRollbackBackup auto-selects newest non-rollback", () => {
    const names = ["site_20260101000000", "site_20260102000000", "rollback_site_20260103000000", "other_20260104000000"];
    const selectedBackup = selectRollbackBackup(names, {targetBaseName: "site", currentTimestamp: "20260102010000"});
    assert.equal(selectedBackup.name, "site_20260102000000");
    assert.equal(selectedBackup.explicit, false);
    assert.equal(selectedBackup.ageText, "1h ago");
    assert.throws(() => selectRollbackBackup(names, {targetBaseName: "none"}), error => error.kind === "abort");
});

test("selectRollbackBackup explicit name allows rollback prefix and validates", () => {
    const names = ["site_20260101000000", "rollback_site_20260103000000", "other_20260104000000"];
    const selectedBackup = selectRollbackBackup(names, {targetBaseName: "site", explicitName: "rollback_site_20260103000000"});
    assert.equal(selectedBackup.name, "rollback_site_20260103000000");
    assert.equal(selectedBackup.explicit, true);
    for (const explicitName of ["bad", "other_20260104000000", "site_20990101000000"]) {
        assert.throws(() => selectRollbackBackup(names, {targetBaseName: "site", explicitName}), error => error.kind === "abort", explicitName);
    }
});

test("resolveArtifact handles files, dirs, and globs", () => {
    const root = mkdtempSync(join(tmpdir(), "wherry-art-"));
    const libs = join(root, "build", "libs");
    mkdirSync(libs, {recursive: true});
    writeFileSync(join(libs, "app.jar"), "abc");
    mkdirSync(join(root, "dist"));
    writeFileSync(join(root, "single.txt"), "hello");

    const file = resolveArtifact(join(root, "single.txt"));
    assert.equal(file.kind, "file");
    assert.equal(file.size, 5);
    assert.equal(resolveArtifact(join(root, "dist")).kind, "dir");

    const globbed = resolveArtifact(join(libs, "*.jar"));
    assert.equal(globbed.path, join(libs, "app.jar"));
    assert.equal(globbed.kind, "file");

    assert.throws(() => resolveArtifact(join(libs, "*.war")), error => error.kind === "fail");
    assert.throws(() => resolveArtifact(join(root, "missing")), error => error.kind === "fail");

    writeFileSync(join(libs, "b.jar"), "x");
    assert.throws(() => resolveArtifact(join(libs, "*.jar")), error => error.kind === "fail" && error.details.length === 2);

    assert.throws(() => resolveArtifact(join(root, "dist"), {type: "file"}), error => error.kind === "fail");
    assert.throws(() => resolveArtifact(join(root, "single.txt"), {type: "dir"}), error => error.kind === "fail");
    assert.equal(resolveArtifact(join(root, "dist"), {type: "dir"}).kind, "dir");
});

test("resolveArtifact accepts a real path containing glob characters", () => {
    const root = mkdtempSync(join(tmpdir(), "wherry-bracket-"));
    mkdirSync(join(root, "build", "[id]"), {recursive: true});
    const jar = join(root, "build", "[id]", "app.jar");
    writeFileSync(jar, "x");
    const result = resolveArtifact(jar);
    assert.equal(result.path, jar);
    assert.equal(result.kind, "file");
});
