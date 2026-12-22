import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {chmodSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {test} from "node:test";
import {buildRsyncArgs, escapeRemotePath, hasRsyncRemoteEscaping} from "../src/lib/rsync.js";

function createCtx({artifact = {kind: "dir", path: "/build/dist"}, targetKind = "dir", ignore} = {}) {
    return {
        artifact,
        config: {ssh: {host: "deploy@example.com"}, target: "/srv/my site", ignore, root: "/etc/wherry"},
        server: targetKind === null ? undefined : {targetKind},
    };
}

test("escapeRemotePath escapes shell-special characters and keeps safe and non-ASCII ones", () => {
    assert.equal(escapeRemotePath("/srv/my site/a(b)$c.tmp"), "/srv/my\\ site/a\\(b\\)\\$c.tmp");
    assert.equal(escapeRemotePath("/srv/it's*[x]\\y"), "/srv/it\\'s\\*\\[x\\]\\\\y");
    assert.equal(escapeRemotePath("/home/app-1/dist_v2.tmp"), "/home/app-1/dist_v2.tmp");
    assert.equal(escapeRemotePath("/srv/배포 🚀"), "/srv/배포\\ 🚀");
});

test("hasRsyncRemoteEscaping is false for openrsync, even with a newer compat version", () => {
    assert.equal(hasRsyncRemoteEscaping("openrsync: protocol version 29\nrsync version 2.6.9 compatible"), false);
    assert.equal(hasRsyncRemoteEscaping("openrsync: protocol version 29\nrsync version 3.9.0 compatible"), false);
});

test("hasRsyncRemoteEscaping is false below 3.2.4", () => {
    for (const version of ["2.6.9", "3.0.9", "3.1.3", "3.2.3"]) {
        assert.equal(hasRsyncRemoteEscaping(`rsync  version ${version}  protocol version 31`), false, version);
    }
});

test("hasRsyncRemoteEscaping is true from 3.2.4 on", () => {
    for (const version of ["3.2.4", "3.2.7", "3.10.0", "4.0.0"]) {
        assert.equal(hasRsyncRemoteEscaping(`rsync  version ${version}  protocol version 32`), true, version);
    }
});

test("hasRsyncRemoteEscaping is false for empty output", () => {
    assert.equal(hasRsyncRemoteEscaping(""), false);
});

test("buildRsyncArgs never passes -s or --protect-args, which openrsync rejects", () => {
    const dirArgs = buildRsyncArgs(createCtx(), {dryRun: false, rsyncEscapes: false});
    const fileArgs = buildRsyncArgs(createCtx({artifact: {kind: "file", path: "/build/app.jar"}}), {dryRun: false, rsyncEscapes: false});
    for (const args of [dirArgs, fileArgs]) {
        assert.ok(!args.some(item => item === "--protect-args" || /^-[^-]*s/.test(item)), args.join(" "));
    }
});

test("buildRsyncArgs escapes the remote target and copy-dest when rsync does not", () => {
    const args = buildRsyncArgs(createCtx(), {dryRun: false, rsyncEscapes: false});
    assert.ok(args.includes("--copy-dest=/srv/my\\ site"));
    assert.equal(args.at(-1), "deploy@example.com:/srv/my\\ site.tmp/");
});

test("buildRsyncArgs passes paths raw when rsync escapes them itself", () => {
    const args = buildRsyncArgs(createCtx(), {dryRun: false, rsyncEscapes: true});
    assert.ok(args.includes("--copy-dest=/srv/my site"));
    assert.equal(args.at(-1), "deploy@example.com:/srv/my site.tmp/");
});

test("buildRsyncArgs adds --dry-run and omits copy-dest without an existing dir target", () => {
    const args = buildRsyncArgs(createCtx({targetKind: null}), {dryRun: true, rsyncEscapes: true});
    assert.ok(args.includes("--dry-run"));
    assert.ok(!args.some(item => item.startsWith("--copy-dest=")));
});

test("buildRsyncArgs for a file has no trailing slash, copy-dest, or ignore options", () => {
    const ctx = createCtx({artifact: {kind: "file", path: "/build/app.jar"}, ignore: ["*.map"]});
    const args = buildRsyncArgs(ctx, {dryRun: false, rsyncEscapes: false});
    assert.equal(args.at(-2), "/build/app.jar");
    assert.equal(args.at(-1), "deploy@example.com:/srv/my\\ site.tmp");
    assert.ok(!args.some(item => item.startsWith("--copy-dest=") || item.startsWith("--exclude")));
});

test("buildRsyncArgs maps ignore patterns and ignore files to exclude options", () => {
    const patternArgs = buildRsyncArgs(createCtx({ignore: ["*.map", ".git"]}), {dryRun: false, rsyncEscapes: true});
    assert.ok(patternArgs.includes("--exclude=*.map") && patternArgs.includes("--exclude=.git"));
    const fileArgs = buildRsyncArgs(createCtx({ignore: ".deployignore"}), {dryRun: false, rsyncEscapes: true});
    assert.ok(fileArgs.includes("--exclude-from=/etc/wherry/.deployignore"));
});

const hasLocalRsync = spawnSync("rsync", ["--version"]).status === 0;

test("changing permissions on an uploaded file leaves the live file untouched", {skip: !hasLocalRsync}, t => {
    const root = mkdtempSync(join(tmpdir(), "wherry-rsync-"));
    t.after(() => rmSync(root, {recursive: true, force: true}));
    const [artifact, target, tmpTarget] = ["artifact", "target", "target.tmp"].map(name => join(root, name));
    for (const dir of [artifact, target]) {
        mkdirSync(dir);
        writeFileSync(join(dir, "run.sh"), "echo ok\n");
    }
    chmodSync(join(target, "run.sh"), 0o755);

    const ctx = createCtx({artifact: {kind: "dir", path: artifact}});
    ctx.config.target = target;
    // Forward --link-dest too, so that going back to it fails this test
    const reuseArgs = buildRsyncArgs(ctx, {dryRun: false, rsyncEscapes: true}).filter(item => /^--(copy|link)-dest=/.test(item));
    const result = spawnSync("rsync", ["-r", "--checksum", ...reuseArgs, `${artifact}/`, `${tmpTarget}/`], {encoding: "utf8"});
    assert.equal(result.status, 0, result.stderr);
    chmodSync(join(tmpTarget, "run.sh"), 0o644);

    assert.equal(statSync(join(target, "run.sh")).mode & 0o777, 0o755);
});
