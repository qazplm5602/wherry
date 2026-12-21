import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {test} from "node:test";
import {parseServerOutput} from "../src/lib/ssh.js";
import {createReleaseScript} from "../src/steps/prepare.js";

function setup(remotePath) {
    const dir = mkdtempSync(join(tmpdir(), "wherry-release-"));
    const lockDir = join(dir, "wherry.lock");
    mkdirSync(lockDir);
    const ctx = {profile: "prod", command: "deploy", config: {target: join(dir, "app"), log: {remotePath: remotePath?.(dir) ?? null}}};
    return {dir, lockDir, ctx};
}

function runScript(ctx, result) {
    return spawnSync("sh", ["-c", createReleaseScript(ctx, result)], {encoding: "utf8"});
}

test("release script only releases the lock when LOG_PATH is not set", () => {
    const {dir, lockDir, ctx} = setup();
    const result = runScript(ctx, "ok");
    assert.equal(result.status, 0);
    assert.equal(result.stderr, "");
    assert.equal(result.stdout, "");
    assert.equal(existsSync(lockDir), false);
    assert.deepEqual(readdirSync(dir), []);
});

test("release script appends one line ending with the target and releases the lock", () => {
    const {dir, lockDir, ctx} = setup(base => join(base, "deploy.log"));
    assert.equal(runScript(ctx, "ok").status, 0);
    assert.equal(existsSync(lockDir), false);
    const lines = readFileSync(join(dir, "deploy.log"), "utf8").trimEnd().split("\n");
    assert.equal(lines.length, 1);
    assert.match(lines[0], /^\S+ prod deploy ok .+\/app$/);
});

test("release script treats spaces and shell syntax in LOG_PATH as plain characters", () => {
    const {dir, ctx} = setup(base => join(base, "my log $(echo x).log"));
    runScript(ctx, "fail");
    assert.deepEqual(readdirSync(dir), ["my log $(echo x).log"]);
});

test("release script reports a failed log write but still releases the lock", () => {
    const {lockDir, ctx} = setup(base => join(base, "missing-dir", "deploy.log"));
    const result = runScript(ctx, "ok");
    assert.equal(existsSync(lockDir), false);
    assert.equal(parseServerOutput(result.stdout).get("LOG_WRITE"), "failed");
});

test("release script does not report a successful log write", () => {
    const {ctx} = setup(base => join(base, "deploy.log"));
    assert.equal(parseServerOutput(runScript(ctx, "ok").stdout).get("LOG_WRITE"), undefined);
});
