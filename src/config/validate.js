import {existsSync, statSync} from "node:fs";
import {homedir} from "node:os";
import {join, posix, resolve} from "node:path";
import schema from "../../schemas/wherry.schema.json" with {type: "json"};
import {defaultTranslator} from "../lib/i18n.js";
import {StepStop} from "../lib/stop.js";

function abort(summary, details = []) {
    return new StepStop({kind: "abort", summary, details});
}

function isBlank(value) {
    return typeof value !== "string" || value.trim() === "";
}

function isPlainObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

function findUnknownKeys(value, schemaNode, prefix = "") {
    if (!isPlainObject(value) || !schemaNode.properties) {
        return [];
    }
    return Object.entries(value).flatMap(([key, child]) => Object.hasOwn(schemaNode.properties, key)
        ? findUnknownKeys(child, schemaNode.properties[key], `${prefix}${key}.`)
        : [`${prefix}${key}`]);
}

export function validateProfileName(profile, t = defaultTranslator) {
    if (typeof profile !== "string" || !/^[A-Za-z0-9_-]+$/.test(profile)) {
        throw abort(t("config.profileInvalid", {profile: String(profile)}), [t("config.profileInvalidHint")]);
    }
}

export function validateHost(host, t = defaultTranslator) {
    if (isBlank(host)) {
        throw abort(t("config.hostRequired"));
    }
    if (host.startsWith("-")) {
        throw abort(t("config.hostDash"));
    }
    if (!/^[A-Za-z0-9._@:[\]%-]+$/.test(host)) {
        throw abort(t("config.hostChars"), [t("config.hostCharsHint")]);
    }
}

export function validateRemotePath(pathValue, fieldName, t = defaultTranslator) {
    if (isBlank(pathValue)) {
        throw abort(t("config.fieldRequired", {field: fieldName}));
    }
    if (!pathValue.startsWith("/")) {
        throw abort(t("config.fieldAbsolute", {field: fieldName}), [pathValue]);
    }
    if (pathValue === "/") {
        throw abort(t("config.fieldNotRoot", {field: fieldName}));
    }
    if (/[\x00\n\r]/.test(pathValue)) {
        throw abort(t("config.fieldControlChars", {field: fieldName}));
    }
    
    const segments = pathValue.split("/").slice(1);
    if (segments.at(-1) === "") {
        segments.pop();
    }
    if (segments.some(segment => segment === "" || segment === "." || segment === "..")) {
        throw abort(t("config.fieldSegments", {field: fieldName}), [pathValue]);
    }
    if (posix.normalize(pathValue) === "/") {
        throw abort(t("config.fieldNotRoot", {field: fieldName}));
    }
    
    return pathValue.replace(/\/+$/, "");
}

function validateOptionalString(value, name, t) {
    if (value === undefined) {
        return null;
    }
    if (isBlank(value)) {
        throw abort(t("config.nonEmptyString", {name}));
    }
    return value;
}

function validateGit(git, t) {
    if (git === undefined) {
        return null;
    }
    if (!isPlainObject(git)) {
        throw abort(t("config.mustBeObject", {name: "git"}));
    }
    if (isBlank(git.branch)) {
        throw abort(t("config.nonEmptyString", {name: "git.branch"}));
    }
    return {branch: git.branch};
}

function validatePositiveNumber(value, name, t) {
    if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
        throw abort(t("config.positiveNumber", {name}), [t("config.got", {value: JSON.stringify(value)})]);
    }
    return value;
}

function validateHealth(health, t) {
    if (health === undefined) {
        return null;
    }
    if (!isPlainObject(health)) {
        throw abort(t("config.mustBeObject", {name: "health"}));
    }
    if (isBlank(health.command)) {
        throw abort(t("config.nonEmptyString", {name: "health.command"}));
    }
    const autoRollback = health.autoRollback ?? false;
    if (typeof autoRollback !== "boolean") {
        throw abort(t("config.autoRollbackBoolean"));
    }
    return {
        command: health.command,
        timeout: validatePositiveNumber(health.timeout ?? 60, "health.timeout", t),
        interval: validatePositiveNumber(health.interval ?? 3, "health.interval", t),
        autoRollback,
    };
}

function validateBackup(backup, envConfig, t) {
    if (backup !== undefined && !isPlainObject(backup)) {
        throw abort(t("config.mustBeObject", {name: "backup"}));
    }
    const normalizedDir = validateRemotePath(envConfig.BACKUP_DIR, "BACKUP_DIR", t);

    // Not `??`: a null must fail validation instead of silently becoming 10
    const keep = backup?.keep === undefined ? 10 : backup.keep;
    if (!Number.isInteger(keep) || keep < 1) {
        throw abort(t("config.backupKeep"), [t("config.got", {value: JSON.stringify(keep)})]);
    }
    return {dir: normalizedDir, keep};
}

function validateLog(log, envConfig, root, t) {
    if (log !== undefined && !isPlainObject(log)) {
        throw abort(t("config.mustBeObject", {name: "log"}));
    }
    // Server log is opt-in: the path differs per server, so it lives in .env.<profile>
    const remotePath = isBlank(envConfig.LOG_PATH) ? null : validateRemotePath(envConfig.LOG_PATH, "LOG_PATH", t);
    if (log === undefined) {
        return {dir: null, keep: null, remotePath};
    }

    const dir = validateOptionalString(log.dir, "log.dir", t) ?? "logs";
    // Not `??`: a null meant as "unlimited" must not silently become 20 and prune logs
    const keep = log.keep === undefined ? 20 : log.keep;
    if (!Number.isInteger(keep) || keep < 0) {
        throw abort(t("config.logKeep"), [t("config.got", {value: JSON.stringify(keep)})]);
    }
    return {dir: resolve(root, dir), keep: keep === 0 ? null : keep, remotePath};
}

function validateIgnore(ignore, t) {
    if (ignore === undefined) {
        return null;
    }
    const items = Array.isArray(ignore) ? ignore : [ignore];
    if (items.length === 0 || items.some(isBlank)) {
        throw abort(t("config.ignoreInvalid"));
    }
    return ignore;
}

function expandHome(pathValue) {
    return pathValue.startsWith("~/") ? join(homedir(), pathValue.slice(2)) : pathValue;
}

function validateSsh(envConfig, configDir, t) {
    validateHost(envConfig.SSH_HOST, t);

    let port = null;
    if (envConfig.SSH_PORT !== undefined && envConfig.SSH_PORT !== "") {
        port = Number(envConfig.SSH_PORT);
        if (!/^\d+$/.test(envConfig.SSH_PORT) || port < 1 || port > 65535) {
            throw abort(t("config.portInvalid"), [t("config.got", {value: envConfig.SSH_PORT})]);
        }
    }

    let key = null;
    if (envConfig.SSH_KEY !== undefined && envConfig.SSH_KEY !== "") {
        key = resolve(configDir, expandHome(envConfig.SSH_KEY));
        if (!existsSync(key) || !statSync(key).isFile()) {
            throw abort(t("config.keyMissing"), [key]);
        }
    }

    return {host: envConfig.SSH_HOST, port, key};
}

export function validateConfig(rawConfig, envConfig, {configDir, configPath, t = defaultTranslator}) {
    if (!isPlainObject(rawConfig)) {
        throw abort(t("config.rootObject"), [configPath]);
    }

    // A misspelled key would otherwise be ignored and its default applied
    const unknownKeys = findUnknownKeys(rawConfig, schema);
    if (unknownKeys.length > 0) {
        throw abort(t("config.unknownKeys"), unknownKeys);
    }

    // Resolved against root, not cwd, so paths stay stable wherever wherry runs
    const root = resolve(configDir, validateOptionalString(rawConfig.root, "root", t) ?? ".");
    if (rawConfig.root !== undefined && !(existsSync(root) && statSync(root).isDirectory())) {
        throw abort(t("config.rootNotDirectory"), [root]);
    }

    if (isBlank(rawConfig.source)) {
        throw abort(t("config.nonEmptyString", {name: "source"}));
    }
    const source = resolve(root, rawConfig.source);

    const type = rawConfig.type ?? "auto";
    if (!["auto", "dir", "file"].includes(type)) {
        throw abort(t("config.typeInvalid"), [t("config.got", {value: JSON.stringify(type)})]);
    }

    const normalizedTarget = validateRemotePath(envConfig.TARGET_PATH, "TARGET_PATH", t);

    return {
        root,
        source,
        type,
        target: normalizedTarget,
        git: validateGit(rawConfig.git, t),
        build: validateOptionalString(rawConfig.build, "build", t),
        after: validateOptionalString(rawConfig.after, "after", t),
        health: validateHealth(rawConfig.health, t),
        backup: validateBackup(rawConfig.backup, envConfig, t),
        ignore: validateIgnore(rawConfig.ignore, t),
        log: validateLog(rawConfig.log, envConfig, root, t),
        ssh: validateSsh(envConfig, configDir, t),
    };
}
