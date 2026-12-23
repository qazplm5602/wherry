import assert from "node:assert/strict";
import {mkdirSync, mkdtempSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {test} from "node:test";
import {discoverConfigFile, loadConfig, loadEnvProfile} from "../src/config/load.js";
import {validateConfig} from "../src/config/validate.js";
import {StepStop} from "../src/lib/stop.js";
import {buildStep} from "../src/steps/build.js";

function makeDir() {
    return mkdtempSync(join(tmpdir(), "wherry-config-"));
}

const RAW = {source: "dist"};
const ENV = {SSH_HOST: "deploy@example.com", TARGET_PATH: "/srv/app", BACKUP_DIR: "/srv/backup"};
const OPTS = {configDir: "/proj", configPath: "/proj/wherry.config.json"};

function assertAbort(fn, pattern) {
    assert.throws(fn, error => {
        assert.ok(error instanceof StepStop);
        assert.equal(error.kind, "abort");
        assert.match(`${error.summary} ${error.details.join(" ")}`, pattern);
        return true;
    });
}

test("loads .json config with env profile", async () => {
    const dir = makeDir();
    writeFileSync(join(dir, "wherry.config.json"), JSON.stringify({...RAW, ignore: ["*.map"]}));
    writeFileSync(join(dir, ".env.prod"), "SSH_HOST=h.example.com\nSSH_PORT=2222\nTARGET_PATH=/srv/app\nBACKUP_DIR=/srv/backup\n");

    const loadedConfig = await loadConfig({cwd: dir, profile: "prod", locale: "en"});
    assert.equal(loadedConfig.config.source, join(dir, "dist"));
    assert.equal(loadedConfig.config.type, "auto");
    assert.equal(loadedConfig.config.ssh.port, 2222);
    assert.equal(loadedConfig.config.backup.keep, 10);
    assert.deepEqual(loadedConfig.config.ignore, ["*.map"]);
    assert.deepEqual(loadedConfig.secrets, []);
});

test("loads .mjs config from deploy/ and resolves source against configDir", async () => {
    const dir = makeDir();
    mkdirSync(join(dir, "deploy"));
    writeFileSync(join(dir, "deploy", "wherry.config.mjs"), `export default ${JSON.stringify({...RAW, source: "../build/*.js"})};\n`);
    writeFileSync(join(dir, "deploy", ".env.stg"), "SSH_HOST=h\nTARGET_PATH=/srv/app\nBACKUP_DIR=/srv/backup\n");

    const loadedConfig = await loadConfig({cwd: dir, profile: "stg", locale: "en"});
    assert.equal(loadedConfig.configDir, join(dir, "deploy"));
    assert.equal(loadedConfig.config.source, join(dir, "build", "*.js"));
});

test("mjs with bare import is reported", async () => {
    const dir = makeDir();
    writeFileSync(join(dir, "wherry.config.mjs"), "import x from \"nonexistent-pkg\";\nexport default x;\n");
    writeFileSync(join(dir, ".env.prod"), "SSH_HOST=h\nTARGET_PATH=/srv/app\nBACKUP_DIR=/srv/backup\n");
    await assert.rejects(loadConfig({cwd: dir, profile: "prod", locale: "en"}), error => {
        assert.ok(error instanceof StepStop);
        assert.match(error.summary, /Package imports/);
        return true;
    });
});

test("rejects .js/.cjs config with rename hint", () => {
    const dir = makeDir();
    writeFileSync(join(dir, "wherry.config.js"), "");
    assertAbort(() => discoverConfigFile(dir), /\.mjs/);
    assertAbort(() => discoverConfigFile(dir, "x.cjs"), /\.mjs/);
    assertAbort(() => discoverConfigFile(dir, "x.yaml"), /Unsupported/);
});

test("conflicting config files list every path", () => {
    const dir = makeDir();
    mkdirSync(join(dir, "deploy"));
    writeFileSync(join(dir, "wherry.config.json"), "{}");
    writeFileSync(join(dir, "deploy", "wherry.config.mjs"), "");
    assert.throws(() => discoverConfigFile(dir), error => {
        assert.equal(error.kind, "abort");
        assert.equal(error.details.length, 2);
        return true;
    });
});

test("no config file aborts", () => {
    assertAbort(() => discoverConfigFile(makeDir()), /No config file/);
});

test("invalid json names the file", async () => {
    const dir = makeDir();
    writeFileSync(join(dir, "wherry.config.json"), "{oops");
    writeFileSync(join(dir, ".env.prod"), "SSH_HOST=h\nTARGET_PATH=/srv/app\nBACKUP_DIR=/srv/backup\n");
    await assert.rejects(loadConfig({cwd: dir, profile: "prod", locale: "en"}), /wherry\.config\.json/);
});

test("env profile parsing and missing file", () => {
    const dir = makeDir();
    writeFileSync(join(dir, ".env.prod"), "A=one\nB=\nC=two\nSSH_PORT=22\nAPI_TOKEN=super-secret-value\nDB_PASS=abc\n");
    const {env, secrets} = loadEnvProfile(dir, "prod");
    assert.equal(env.A, "one");
    assert.deepEqual(secrets, ["super-secret-value"]);
    assertAbort(() => loadEnvProfile(dir, "nope"), /\.env\.nope/);
    assertAbort(() => loadEnvProfile(dir, "../x"), /profile/i);
});

test("TARGET_PATH and BACKUP_DIR come from env", () => {
    const config = validateConfig(RAW, {...ENV, TARGET_PATH: "/other", BACKUP_DIR: "/bk"}, OPTS);
    assert.equal(config.target, "/other");
    assert.equal(config.backup.dir, "/bk");
});

test("root re-bases source and log.dir while the env profile stays in the config dir", async () => {
    const dir = makeDir();
    mkdirSync(join(dir, "deploy"));
    writeFileSync(join(dir, "deploy", "wherry.config.json"), JSON.stringify({...RAW, root: "..", log: {dir: "out/logs"}}));
    writeFileSync(join(dir, "deploy", ".env.prod"), "SSH_HOST=h\nTARGET_PATH=/srv/app\nBACKUP_DIR=/srv/backup\n");

    const loadedConfig = await loadConfig({cwd: dir, profile: "prod", locale: "en"});
    assert.equal(loadedConfig.config.root, dir);
    assert.equal(loadedConfig.config.source, join(dir, "dist"));
    assert.equal(loadedConfig.config.log.dir, join(dir, "out", "logs"));
    assert.equal(loadedConfig.envPath, join(dir, "deploy", ".env.prod"));
});

test("root defaults to the config dir and local logging is off without a log block", () => {
    const config = validateConfig(RAW, ENV, OPTS);
    assert.equal(config.root, "/proj");
    assert.equal(config.log.dir, null);
    assert.equal(config.log.remotePath, null);
});

test("an empty log block enables local logging with defaults", () => {
    const config = validateConfig({...RAW, log: {}}, ENV, OPTS);
    assert.equal(config.log.dir, "/proj/logs");
    assert.equal(config.log.keep, 20);
});

test("LOG_PATH enables the server log and must be an absolute remote path", () => {
    assert.equal(validateConfig(RAW, {...ENV, LOG_PATH: "/var/log/wherry.log"}, OPTS).log.remotePath, "/var/log/wherry.log");
    assert.equal(validateConfig(RAW, {...ENV, LOG_PATH: ""}, OPTS).log.remotePath, null);
    assertAbort(() => validateConfig(RAW, {...ENV, LOG_PATH: "wherry.log"}, OPTS), /LOG_PATH/);
});

test("log.keep accepts a positive integer, and 0 keeps every log", () => {
    assert.equal(validateConfig({...RAW, log: {keep: 5}}, ENV, OPTS).log.keep, 5);
    assert.equal(validateConfig({...RAW, log: {keep: 0}}, ENV, OPTS).log.keep, null);
    for (const bad of [-1, 1.5, "5", true, false, null]) {
        assertAbort(() => validateConfig({...RAW, log: {keep: bad}}, ENV, OPTS), /log\.keep/);
    }
});

test("log.dir may be absolute and root may not be a file", () => {
    assert.equal(validateConfig({...RAW, log: {dir: "/var/wherry-logs"}}, ENV, OPTS).log.dir, "/var/wherry-logs");
    const dir = makeDir();
    writeFileSync(join(dir, "file.txt"), "");
    assertAbort(() => validateConfig({...RAW, root: "file.txt"}, ENV, {...OPTS, configDir: dir}), /root/);
});

test("root and log reject invalid values", () => {
    assertAbort(() => validateConfig({...RAW, root: ""}, ENV, OPTS), /root/);
    for (const bad of ["logs", null, []]) {
        assertAbort(() => validateConfig({...RAW, log: bad}, ENV, OPTS), /log/);
    }
    assertAbort(() => validateConfig({...RAW, log: {dir: ""}}, ENV, OPTS), /log\.dir/);
});

test("an explicit root must be an existing directory", () => {
    const dir = makeDir();
    assertAbort(() => validateConfig({...RAW, root: "typo"}, ENV, {...OPTS, configDir: dir}), /root/);
    assert.equal(validateConfig({...RAW, root: "."}, ENV, {...OPTS, configDir: dir}).root, dir);
});

test("validation errors carry key paths", () => {
    assertAbort(() => validateConfig({...RAW, health: {command: "x", timeout: 0}}, ENV, OPTS), /health\.timeout/);
    assertAbort(() => validateConfig({...RAW, health: {command: "x", interval: -1}}, ENV, OPTS), /health\.interval/);
    assertAbort(() => validateConfig({...RAW, health: {}}, ENV, OPTS), /health\.command/);
    assertAbort(() => validateConfig({...RAW, backup: {keep: 0}}, ENV, OPTS), /backup\.keep/);
    assertAbort(() => validateConfig({...RAW, backup: {keep: null}}, ENV, OPTS), /backup\.keep/);
    assertAbort(() => validateConfig(RAW, {...ENV, BACKUP_DIR: undefined}, OPTS), /BACKUP_DIR/);
    assertAbort(() => validateConfig(RAW, {...ENV, TARGET_PATH: undefined}, OPTS), /TARGET_PATH/);
    assertAbort(() => validateConfig({...RAW, type: "zip"}, ENV, OPTS), /type/);
    assertAbort(() => validateConfig({...RAW, git: {}}, ENV, OPTS), /git\.branch/);
    assertAbort(() => validateConfig({...RAW, source: ""}, ENV, OPTS), /source/);
    assertAbort(() => validateConfig(RAW, {...ENV, SSH_PORT: "70000"}, OPTS), /SSH_PORT/);
    assertAbort(() => validateConfig(RAW, {...ENV, SSH_PORT: "abc"}, OPTS), /SSH_PORT/);
    assertAbort(() => validateConfig(RAW, {TARGET_PATH: "/srv/app", BACKUP_DIR: "/srv/backup"}, OPTS), /SSH_HOST/);
    assertAbort(() => validateConfig(RAW, {...ENV, SSH_KEY: "/no/such/key"}, OPTS), /SSH_KEY/);
});

test("unknown keys abort with their full paths", () => {
    assertAbort(() => validateConfig({...RAW, bakup: {keep: 3}, git: {branch: "main", typo: 1}}, ENV, OPTS), /bakup git\.typo/);
    assertAbort(() => validateConfig({...RAW, constructor: 1}, ENV, OPTS), /constructor/);
    assert.doesNotThrow(() => validateConfig({...RAW, $schema: "./wherry.schema.json", ignore: ["*.map"]}, ENV, OPTS));
});

test("accepts existing SSH_KEY and health defaults", () => {
    const dir = makeDir();
    const key = join(dir, "id");
    writeFileSync(key, "");
    const config = validateConfig({...RAW, health: {command: "curl -f x"}}, {...ENV, SSH_KEY: key}, OPTS);
    assert.equal(config.ssh.key, key);
    assert.deepEqual(config.health, {command: "curl -f x", timeout: 60, interval: 3, autoRollback: false});
});

test("relative SSH_KEY is resolved against the .env directory", async () => {
    const dir = makeDir();
    const deployDir = join(dir, "deploy");
    mkdirSync(join(deployDir, "keys"), {recursive: true});
    writeFileSync(join(deployDir, "keys", "stg"), "");
    writeFileSync(join(deployDir, "wherry.config.json"), JSON.stringify(RAW));
    writeFileSync(join(deployDir, ".env.stg"), "SSH_HOST=h\nSSH_KEY=./keys/stg\nTARGET_PATH=/srv/app\nBACKUP_DIR=/srv/backup\n");

    for (const cwd of [dir, deployDir]) {
        const {config} = await loadConfig({cwd, profile: "stg", configPath: join(deployDir, "wherry.config.json"), locale: "en"});
        assert.equal(config.ssh.key, join(deployDir, "keys", "stg"));
    }
});

function setShellProfile(t, profile) {
    const previous = process.env.WHERRY_PROFILE;
    t.after(() => {
        if (previous === undefined) {
            delete process.env.WHERRY_PROFILE;
        } else {
            process.env.WHERRY_PROFILE = previous;
        }
    });
    process.env.WHERRY_PROFILE = profile;
}

test("WHERRY_PROFILE is set for .mjs configs and overrides a shell value", async t => {
    setShellProfile(t, "prod");

    const dir = makeDir();
    writeFileSync(join(dir, "wherry.config.mjs"), "export default {source: \"./dist\", build: `build:${process.env.WHERRY_PROFILE}`};\n");
    writeFileSync(join(dir, ".env.stg"), "SSH_HOST=h\nTARGET_PATH=/srv/app\nBACKUP_DIR=/srv/backup\n");

    const {config} = await loadConfig({cwd: dir, profile: "stg", locale: "en"});
    assert.equal(config.build, "build:stg");
});

test("build command inherits WHERRY_PROFILE", async t => {
    setShellProfile(t, "prod");

    const dir = makeDir();
    writeFileSync(join(dir, "wherry.config.json"), JSON.stringify({...RAW, build: "echo \"build:$WHERRY_PROFILE\""}));
    writeFileSync(join(dir, ".env.stg"), "SSH_HOST=h\nTARGET_PATH=/srv/app\nBACKUP_DIR=/srv/backup\n");

    const {config} = await loadConfig({cwd: dir, profile: "stg", locale: "en"});
    const lines = [];
    await buildStep.run({config, t: String}, {detail: line => lines.push(line)});
    assert.deepEqual(lines, ["build:stg"]);
});

function writeFunctionConfig(source, envLines = "") {
    const dir = makeDir();
    writeFileSync(join(dir, "wherry.config.mjs"), source);
    for (const profile of ["stg", "prod"]) {
        writeFileSync(join(dir, `.env.${profile}`), `SSH_HOST=h\nTARGET_PATH=/srv/${profile}\nBACKUP_DIR=/srv/backup\n${envLines}`);
    }
    return dir;
}

test("function config is called with the profile and env of each load", async () => {
    const dir = writeFunctionConfig("export default ({profile, env}) => ({source: \"./dist\", build: `${profile}:${env.TARGET_PATH}`});\n");
    for (const profile of ["stg", "prod"]) {
        const {config} = await loadConfig({cwd: dir, profile, locale: "en"});
        assert.equal(config.build, `${profile}:/srv/${profile}`);
    }
});

test("async function config is awaited", async () => {
    const dir = writeFunctionConfig("export default async ({profile}) => ({source: \"./dist\", build: await Promise.resolve(profile)});\n");
    const {config} = await loadConfig({cwd: dir, profile: "stg", locale: "en"});
    assert.equal(config.build, "stg");
});

test("function config env excludes shell values and is not exported to process.env", async t => {
    process.env.WHERRY_TEST_SHELL = "shell";
    t.after(() => delete process.env.WHERRY_TEST_SHELL);
    const dir = writeFunctionConfig(
        "export default ({env}) => ({source: \"./dist\", build: `${env.WHERRY_TEST_SHELL}:${env.WHERRY_TEST_FILE}`});\n",
        "WHERRY_TEST_FILE=file\n",
    );
    const {config} = await loadConfig({cwd: dir, profile: "stg", locale: "en"});
    assert.equal(config.build, "undefined:file");
    assert.equal(process.env.WHERRY_TEST_FILE, undefined);
});

test("function config cannot change the deploy target through env", async () => {
    const dir = writeFunctionConfig("export default ({env}) => { env.TARGET_PATH = \"/other\"; return {source: \"./dist\"}; };\n");
    const {config} = await loadConfig({cwd: dir, profile: "stg", locale: "en"});
    assert.equal(config.target, "/srv/stg");
});

test("function config errors abort with a clear message", async () => {
    const cases = [
        ["export default () => { throw new Error(\"no url\"); };\n", /threw an error/, ["no url"]],
        ["export default async () => {};\n", /must return a plain object/, []],
        ["export default async () => { throw new Error(\"no url\"); };\n", /threw an error/, ["no url"]],
        ["export default () => {};\n", /must return a plain object/, []],
        ["export default () => [];\n", /must return a plain object/, []],
    ];
    for (const [source, summary, details] of cases) {
        await assert.rejects(loadConfig({cwd: writeFunctionConfig(source), profile: "stg", locale: "en"}), error => {
            assert.ok(error instanceof StepStop);
            assert.equal(error.kind, "abort");
            assert.match(error.summary, summary);
            assert.deepEqual(error.details, details);
            return true;
        });
    }
});
