import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {mkdtempSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {test} from "node:test";
import {fileURLToPath} from "node:url";
import pkg from "../package.json" with {type: "json"};
import {formatUsage, getExitCode, parseCliArgs, runCli} from "../src/cli.js";
import {createTranslator} from "../src/lib/i18n.js";

const BIN_PATH = fileURLToPath(new URL("../bin/wherry.js", import.meta.url));

function createBufferStream() {
    let text = "";
    return {
        write(chunk) {
            text += String(chunk);
        },
        read() {
            return text;
        },
    };
}

function runBin(args, options = {}) {
    try {
        const stdout = execFileSync(process.execPath, [BIN_PATH, ...args], {
            encoding: "utf8",
            env: {...process.env, WHERRY_LANG: "en", NO_COLOR: "1", ...options.env},
            cwd: options.cwd,
            stdio: ["ignore", "pipe", "pipe"],
        });
        return {status: 0, stdout, stderr: ""};
    } catch (error) {
        return {
            status: error.status,
            stdout: String(error.stdout ?? ""),
            stderr: String(error.stderr ?? ""),
        };
    }
}

test("parseCliArgs parses deploy and rollback commands with options", () => {
    const deployResult = parseCliArgs(
        ["deploy", "prod", "--dry-run", "-c", "custom.json", "--yes", "--locale", "ko"],
        {},
    );
    assert.equal(deployResult.kind, "run");
    assert.deepEqual(deployResult.runOptions, {
        command: "deploy",
        profile: "prod",
        targetBackup: null,
        dryRun: true,
        configPath: "custom.json",
        locale: "ko",
        confirm: false,
    });

    const rollbackResult = parseCliArgs(["rollback", "prod", "app_20260410120000"], {WHERRY_LANG: "en"});
    assert.equal(rollbackResult.kind, "run");
    assert.deepEqual(rollbackResult.runOptions, {
        command: "rollback",
        profile: "prod",
        targetBackup: "app_20260410120000",
        dryRun: false,
        configPath: undefined,
        locale: "en",
        confirm: true,
    });

    const doctorLocal = parseCliArgs(["doctor", "--yes"], {WHERRY_LANG: "en"});
    assert.equal(doctorLocal.kind, "run");
    assert.deepEqual(doctorLocal.runOptions, {
        command: "doctor",
        profile: null,
        targetBackup: null,
        dryRun: false,
        remote: false,
        configPath: undefined,
        locale: "en",
        confirm: false,
    });

    const doctorProfile = parseCliArgs(["doctor", "prod"], {WHERRY_LANG: "en"});
    assert.equal(doctorProfile.kind, "run");
    assert.equal(doctorProfile.runOptions.profile, "prod");
    assert.equal(doctorProfile.runOptions.remote, false);

    const doctorRemote = parseCliArgs(["doctor", "prod", "--remote"], {WHERRY_LANG: "en"});
    assert.equal(doctorRemote.kind, "run");
    assert.equal(doctorRemote.runOptions.profile, "prod");
    assert.equal(doctorRemote.runOptions.remote, true);
});

test("parseCliArgs handles help and version before positional checks", () => {
    assert.equal(parseCliArgs([], {}).kind, "help");
    assert.equal(parseCliArgs(["--help"], {}).command, null);
    assert.equal(parseCliArgs(["deploy", "--help"], {}).command, "deploy");
    assert.equal(parseCliArgs(["rollback", "--help"], {}).command, "rollback");
    assert.equal(parseCliArgs(["doctor", "--help"], {}).command, "doctor");
    assert.equal(parseCliArgs(["-v"], {}).kind, "version");
    assert.equal(parseCliArgs(["deploy", "--version"], {}).kind, "version");
});

test("parseCliArgs validates unknown options, locales, and positional counts", () => {
    const unknownFlag = parseCliArgs(["--locale", "ko", "--nope"], {});
    assert.equal(unknownFlag.kind, "error");
    assert.equal(unknownFlag.locale, "ko");
    assert.equal(unknownFlag.message, createTranslator("ko")("cli.error.unknownOption"));

    const shortYes = parseCliArgs(["deploy", "prod", "-y"], {});
    assert.equal(shortYes.kind, "error");

    const invalidLocale = parseCliArgs(["deploy", "prod", "--locale=fr"], {WHERRY_LANG: "en"});
    assert.equal(invalidLocale.kind, "error");
    assert.match(invalidLocale.message, /fr/);

    const missingProfile = parseCliArgs(["deploy"], {});
    assert.equal(missingProfile.kind, "error");
    assert.equal(missingProfile.helpCommand, "wherry deploy --help");

    const extraDeployArg = parseCliArgs(["deploy", "prod", "extra"], {});
    assert.equal(extraDeployArg.kind, "error");

    const extraRollbackArg = parseCliArgs(["rollback", "prod", "b1", "b2"], {});
    assert.equal(extraRollbackArg.kind, "error");

    const rollbackDryRun = parseCliArgs(["rollback", "prod", "--dry-run"], {});
    assert.equal(rollbackDryRun.kind, "error");
    assert.equal(rollbackDryRun.helpCommand, "wherry rollback --help");

    const doctorDryRun = parseCliArgs(["doctor", "prod", "--dry-run"], {});
    assert.equal(doctorDryRun.kind, "error");
    assert.equal(doctorDryRun.helpCommand, "wherry doctor --help");

    const doctorRemoteNoProfile = parseCliArgs(["doctor", "--remote"], {});
    assert.equal(doctorRemoteNoProfile.kind, "error");
    assert.equal(doctorRemoteNoProfile.helpCommand, "wherry doctor --help");

    const doctorConfigNoProfile = parseCliArgs(["doctor", "-c", "a.json"], {});
    assert.equal(doctorConfigNoProfile.kind, "error");
    assert.equal(doctorConfigNoProfile.helpCommand, "wherry doctor --help");

    const deployRemote = parseCliArgs(["deploy", "prod", "--remote"], {});
    assert.equal(deployRemote.kind, "error");
    assert.equal(deployRemote.helpCommand, "wherry deploy --help");

    const rollbackRemote = parseCliArgs(["rollback", "prod", "--remote"], {});
    assert.equal(rollbackRemote.kind, "error");
    assert.equal(rollbackRemote.helpCommand, "wherry rollback --help");

    const extraDoctorArg = parseCliArgs(["doctor", "prod", "extra"], {});
    assert.equal(extraDoctorArg.kind, "error");

    const emptyConfig = parseCliArgs(["deploy", "prod", "--config", "   "], {});
    assert.equal(emptyConfig.kind, "error");

    const unknownCommand = parseCliArgs(["ship", "prod"], {});
    assert.equal(unknownCommand.kind, "error");
    assert.equal(unknownCommand.helpCommand, "wherry --help");

    const localeBeforeFlag = parseCliArgs(["deploy", "prod", "--locale", "--yes"], {WHERRY_LANG: "ko"});
    assert.equal(localeBeforeFlag.kind, "error");
    assert.equal(localeBeforeFlag.message, createTranslator("ko")("cli.error.missingOptionValue"));

    const booleanWithValue = parseCliArgs(["deploy", "prod", "--dry-run=true"], {WHERRY_LANG: "en"});
    assert.equal(booleanWithValue.kind, "error");
    assert.equal(booleanWithValue.message, createTranslator("en")("cli.error.unexpectedOptionValue"));

    const duplicateLocale = parseCliArgs(["--locale", "en", "--locale", "ko", "--help"], {});
    assert.equal(duplicateLocale.kind, "help");
    assert.equal(duplicateLocale.locale, "ko");

    const dashProfile = parseCliArgs(["deploy", "--", "-prod"], {WHERRY_LANG: "en"});
    assert.equal(dashProfile.kind, "run");
    assert.equal(dashProfile.runOptions.profile, "-prod");
});

test("getExitCode maps run results to 0, 1, and 3", () => {
    assert.equal(getExitCode({ok: true, cancelled: false, stop: null}), 0);
    assert.equal(getExitCode({ok: false, cancelled: true, stop: null}), 1);
    assert.equal(getExitCode({ok: false, cancelled: false, stop: {kind: "abort"}}), 1);
    assert.equal(getExitCode({ok: false, cancelled: false, stop: {kind: "fail"}}), 1);
    assert.equal(getExitCode({ok: false, cancelled: false, stop: {kind: "unknown"}}), 3);
});

test("formatUsage renders global and subcommand help", () => {
    const t = createTranslator("en");
    assert.match(formatUsage(t), /WHERRY_LANG/);
    assert.match(formatUsage(t), /NO_COLOR/);
    assert.match(formatUsage(t, "deploy"), /wherry deploy <profile>/);
    assert.match(formatUsage(t, "rollback"), /wherry rollback <profile> \[backup\]/);
    assert.doesNotMatch(formatUsage(t, "rollback"), /--dry-run/);
    assert.match(formatUsage(t, "doctor"), /wherry doctor \[profile\]/);
    assert.match(formatUsage(t, "doctor"), /--remote/);
    assert.doesNotMatch(formatUsage(t, "doctor"), /--dry-run/);
    assert.match(formatUsage(t), /doctor \[profile\]/);
});

test("runCli dispatches help, version, errors, run results, and unexpected throws", async () => {
    const stdout = createBufferStream();
    const stderr = createBufferStream();

    assert.equal(await runCli(["--version"], {version: "1.2.3", stdout, stderr}), 0);
    assert.equal(stdout.read(), "wherry 1.2.3\n");

    const errOut = createBufferStream();
    assert.equal(await runCli(["deploy"], {env: {WHERRY_LANG: "en"}, stdout, stderr: errOut}), 2);
    assert.match(errOut.read(), /wherry deploy --help/);

    let received = null;
    const okCode = await runCli(["deploy", "prod", "--yes"], {
        env: {WHERRY_LANG: "en"},
        stdout,
        stderr,
        async runCommand(options) {
            received = options;
            return {ok: true, cancelled: false, stop: null};
        },
    });
    assert.equal(okCode, 0);
    assert.equal(received.profile, "prod");
    assert.equal(received.confirm, false);

    const unknownCode = await runCli(["deploy", "prod"], {
        env: {WHERRY_LANG: "en"},
        stdout,
        stderr,
        async runCommand() {
            return {ok: false, cancelled: false, stop: {kind: "unknown"}};
        },
    });
    assert.equal(unknownCode, 3);

    const crashOut = createBufferStream();
    const crashCode = await runCli(["deploy", "prod"], {
        env: {WHERRY_LANG: "en"},
        stdout,
        stderr: crashOut,
        async runCommand() {
            throw new Error("boom");
        },
    });
    assert.equal(crashCode, 1);
    assert.match(crashOut.read(), /boom/);
});

test("bin/wherry.js subprocess E2E checks", () => {
    const versionResult = runBin(["--version"]);
    assert.equal(versionResult.status, 0);
    assert.equal(versionResult.stdout, `wherry ${pkg.version}\n`);
    assert.equal(versionResult.stderr, "");

    const helpResult = runBin([]);
    assert.equal(helpResult.status, 0);
    assert.match(helpResult.stdout, /wherry <command> \[options\]/);

    const koErrorResult = runBin(["--locale", "ko", "--bad-flag"]);
    assert.equal(koErrorResult.status, 2);
    assert.match(koErrorResult.stderr, /알 수 없는 옵션입니다/);
    assert.match(koErrorResult.stderr, /wherry --help/);

    const emptyDir = mkdtempSync(join(tmpdir(), "wherry-cli-e2e-"));
    const missingConfigResult = runBin(["deploy", "prod", "--dry-run"], {cwd: emptyDir});
    assert.equal(missingConfigResult.status, 1);
});
