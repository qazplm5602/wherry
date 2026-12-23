import {existsSync, readFileSync} from "node:fs";
import {basename, dirname, extname, join, resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {parseEnv} from "node:util";
import {createTranslator, defaultTranslator, detectLocale} from "../lib/i18n.js";
import {StepStop} from "../lib/stop.js";
import {validateConfig, validateProfileName} from "./validate.js";

const CONFIG_NAMES = ["wherry.config.json", "wherry.config.mjs"];
const LEGACY_NAMES = ["wherry.config.js", "wherry.config.cjs"];

const PLAIN_KEYS = new Set(["SSH_HOST", "SSH_PORT", "SSH_KEY", "TARGET_PATH", "BACKUP_DIR", "LOG_PATH"]);
const SECRET_KEY_PATTERN = /(SECRET|TOKEN|PASSWORD|PASSWD|PASS|AUTH|CREDENTIAL|API_KEY|PRIVATE_KEY)/i;

function abort(summary, details = []) {
    return new StepStop({kind: "abort", summary, details});
}

export function discoverConfigFile(cwd, explicitPath, t = defaultTranslator) {
    if (explicitPath) {
        const resolvedPath = resolve(cwd, explicitPath);
        const extension = extname(resolvedPath);
        if (extension === ".js" || extension === ".cjs") {
            throw abort(t("config.extJsNotAllowed", {ext: extension}), [t("config.renameMjs")]);
        }
        if (extension !== ".json" && extension !== ".mjs") {
            throw abort(t("config.extUnsupported", {ext: extension || "(none)"}), [t("config.useJsonOrMjs")]);
        }
        if (!existsSync(resolvedPath)) {
            throw abort(t("config.fileNotFound"), [resolvedPath]);
        }
        return resolvedPath;
    }

    const dirs = [cwd, join(cwd, "deploy")];
    const legacy = dirs.flatMap(dir => LEGACY_NAMES.map(name => join(dir, name))).filter(existsSync);
    if (legacy.length > 0) {
        throw abort(t("config.legacyUnsupported"), [...legacy, t("config.legacyRename")]);
    }

    const found = dirs.flatMap(dir => CONFIG_NAMES.map(name => join(dir, name))).filter(existsSync);
    if (found.length > 1) {
        throw abort(t("config.multipleFound"), found);
    }
    if (found.length === 0) {
        throw abort(t("config.noneFound"), [t("config.noneFoundDetail", {names: CONFIG_NAMES.join(", "), dirs: dirs.join(", ")})]);
    }
    return found[0];
}

export function loadEnvProfile(configDir, profile, t = defaultTranslator) {
    validateProfileName(profile, t);

    const envPath = join(configDir, `.env.${profile}`);
    if (!existsSync(envPath)) {
        throw abort(t("config.envNotFound", {profile}), [envPath]);
    }

    const env = parseEnv(readFileSync(envPath, "utf8"));
    const secrets = Object.entries(env)
        .filter(([key, value]) => !PLAIN_KEYS.has(key) && SECRET_KEY_PATTERN.test(key) && value.trim().length >= 4)
        .map(([, value]) => value);
    return {env, envPath, secrets};
}

async function readConfigFile(resolvedPath, t) {
    const fileName = basename(resolvedPath);

    if (extname(resolvedPath) === ".json") {
        try {
            return JSON.parse(readFileSync(resolvedPath, "utf8"));
        } catch (error) {
            throw abort(t("config.cannotRead", {file: fileName}), [error.message]);
        }
    }

    let importedModule;
    try {
        importedModule = await import(pathToFileURL(resolvedPath).href);
    } catch (error) {
        if (error?.code === "ERR_MODULE_NOT_FOUND") {
            throw abort(t("config.bareImports", {file: fileName}), [
                t("config.bareImportsHint"),
                error.message,
            ]);
        }
        throw abort(t("config.cannotLoad", {file: fileName}), [error.message]);
    }

    const value = importedModule.default;
    if (typeof value === "function") {
        return value;
    }
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
        throw abort(t("config.mustDefaultExport", {file: fileName}));
    }
    return value;
}

async function runConfigFunction(createConfig, {profile, env, fileName, t}) {
    let value;
    try {
        // A copy, so the config cannot change the server values wherry deploys with
        value = await createConfig({profile, env: {...env}});
    } catch (error) {
        throw abort(t("config.functionFailed", {file: fileName}), [error instanceof Error ? error.message : String(error)]);
    }
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
        throw abort(t("config.functionMustReturnObject", {file: fileName}));
    }
    return value;
}

export async function loadConfig({cwd = process.cwd(), profile, configPath, locale} = {}) {
    const t = createTranslator(detectLocale(locale));
    const resolvedPath = discoverConfigFile(cwd, configPath, t);
    const configDir = dirname(resolvedPath);

    // Must be set before a .mjs config is imported
    validateProfileName(profile, t);
    process.env.WHERRY_PROFILE = profile;

    const configExport = await readConfigFile(resolvedPath, t);
    const {env, envPath, secrets} = loadEnvProfile(configDir, profile, t);
    const rawConfig = typeof configExport === "function"
        ? await runConfigFunction(configExport, {profile, env, fileName: basename(resolvedPath), t})
        : configExport;
    const config = validateConfig(rawConfig, env, {configDir, configPath: resolvedPath, t});

    return {config, configDir, configPath: resolvedPath, envPath, secrets};
}
