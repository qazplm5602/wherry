import assert from "node:assert/strict";
import {mkdtempSync, readFileSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {test} from "node:test";
import {validateHost, validateRemotePath} from "../src/config/validate.js";
import {loadEnvProfile} from "../src/config/load.js";
import {maskSecrets, runLocal} from "../src/lib/exec.js";
import {buildVars, createSshFailureHelp, parseDoneMark, parseServerOutput, formatSshCommand, shellQuote, wrapServerScript} from "../src/lib/ssh.js";

test("shellQuote handles special chars and single quotes", () => {
    assert.equal(shellQuote("a b"), "'a b'");
    assert.equal(shellQuote("$(rm -rf /); `x`"), "'$(rm -rf /); `x`'");
    assert.equal(shellQuote("it's"), "'it'\\''s'");
});

test("buildVars quotes every value", () => {
    assert.equal(buildVars({A: "x y", B: "it's"}), "A='x y'\nB='it'\\''s'");
});

test("formatSshCommand quotes remote args", () => {
    const command = formatSshCommand({host: "h", port: 22, key: null}, ["ls", "-la", "/a b"]);
    assert.equal(command, "ssh -p 22 'h' 'ls' '-la' '/a b'");
});

test("validateRemotePath rejects unsafe paths", () => {
    for (const bad of ["/a/../b", "//", "/.", "/./", "/a/./b", "/a//b", "rel/path", "/", "/a\nb", "/a\0b", "", undefined]) {
        assert.throws(() => validateRemotePath(bad, "target"), error => error.kind === "abort");
    }
    assert.doesNotThrow(() => validateRemotePath("/srv/app", "target"));
});

test("validateRemotePath strips trailing slashes", () => {
    assert.equal(validateRemotePath("/opt/app/dist/", "target"), "/opt/app/dist");
    assert.equal(validateRemotePath("/opt/app/dist", "target"), "/opt/app/dist");
});

test("validateHost rejects option-like and spaced hosts", () => {
    for (const bad of ["-oProxyCommand=x", "a b", "", "a\nb", "a;touch /tmp/x", "$(id)", "`id`", "a|b", "a&b"]) {
        assert.throws(() => validateHost(bad), error => error.kind === "abort");
    }
    assert.doesNotThrow(() => validateHost("user@host.example.com"));
});

test("maskSecrets prefers longer secrets and ignores empties", () => {
    assert.equal(maskSecrets("abc abcdef abc", ["abc", "abcdef", ""]), "[REDACTED] [REDACTED] [REDACTED]");
    assert.equal(maskSecrets("hello", ["", undefined]), "hello");
});

test("runLocal masks secrets in the log file", async () => {
    const logFile = join(mkdtempSync(join(tmpdir(), "wherry-log-")), "t.log");
    const ctx = {logFile, secrets: ["s3cret"], abortController: new AbortController()};
    const result = await runLocal(ctx, process.execPath, ["-e", "console.log('token=s3cret')"]);
    assert.equal(result.code, 0);
    const log = readFileSync(logFile, "utf8");
    assert.ok(!log.includes("s3cret"));
    assert.ok(log.includes("token=[REDACTED]"));
});

test("formatSshCommand quotes host and key path", () => {
    const command = formatSshCommand({host: "u@h", port: null, key: "/k/my key"});
    assert.equal(command, "ssh -i '/k/my key' 'u@h'");
});

test("createSshFailureHelp matches the hint and command to the cause", () => {
    const sshConfig = {host: "u@h", port: 2222, key: "/k/my key"};
    const cases = [
        ["u@h: Permission denied (publickey,gssapi-keyex,gssapi-with-mic,password).", "ssh.registerKeyHint", "ssh-copy-id"],
        ["u@h: Permission denied (publickey).", "ssh.authHint", "ssh"],
        ["Host key verification failed.", "ssh.hostKeyHint", "ssh"],
        ["ssh: connect to host h port 2222: Operation timed out", "ssh.connectHint", "ssh"],
        ["ssh: connect to host h port 2222: Connection refused", "ssh.connectHint", "ssh"],
        ["ssh: Could not resolve hostname h: nodename nor servname provided, or not known", "ssh.connectHint", "ssh"],
        ["Received disconnect from h", "ssh.checkKey", "ssh"],
    ];
    for (const [stderr, next, program] of cases) {
        assert.deepEqual(createSshFailureHelp(sshConfig, stderr, String), {
            next,
            commands: [`${program} -p 2222 -i '/k/my key' 'u@h'`],
        });
    }
});

test("parseDoneMark reads the real exit code", () => {
    assert.deepEqual(parseDoneMark("x\n__WHERRY_DONE__:7\n"), {finished: true, code: 7});
    assert.deepEqual(parseDoneMark("__WHERRY_DONE__:0"), {finished: true, code: 0});
    assert.deepEqual(parseDoneMark("a=1\n__WHERRY_DONE__\n"), {finished: false, code: null});
    assert.equal(parseServerOutput("a=1\nb=2").get("b"), "2");
});

test("log masking does not break ports but hides token values", () => {
    const dir = mkdtempSync(join(tmpdir(), "wherry-sec-"));
    writeFileSync(join(dir, ".env.prod"), "SSH_PORT=22\nAPI_TOKEN=super-secret-value\n");
    const {secrets} = loadEnvProfile(dir, "prod");
    assert.equal(maskSecrets("year 2022 super-secret-value", secrets), "year 2022 [REDACTED]");
});

test("wrapServerScript builds the remote wrapper without interpolation errors", () => {
    const wrapped = wrapServerScript("echo hi");
    assert.ok(wrapped.includes("__WHERRY_START__"));
    assert.ok(wrapped.includes("trap '' HUP PIPE"));
    assert.ok(wrapped.includes("rc=$?"));
    assert.ok(wrapped.includes("__WHERRY_DONE__:${rc}"));
    assert.ok(wrapped.includes("echo hi"));
});
