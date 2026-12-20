import {parseArgs} from "node:util";
import {run} from "./index.js";
import {createTranslator, detectLocale} from "./lib/i18n.js";

const VALID_LOCALES = new Set(["en", "ko"]);
const VALID_COMMANDS = new Set(["deploy", "rollback", "doctor"]);

const CLI_OPTIONS = {
    "dry-run": {type: "boolean"},
    remote: {type: "boolean"},
    config: {type: "string", short: "c"},
    yes: {type: "boolean"},
    locale: {type: "string"},
    help: {type: "boolean", short: "h"},
    version: {type: "boolean", short: "v"},
};

// Pre-scan argv so --locale applies to help text and parseArgs error messages.
function extractLocaleOption(argv) {
    let locale;
    for (let index = 0; index < argv.length; index += 1) {
        const token = argv[index];
        if (token === "--") {
            break;
        }
        if (token === "--locale") {
            if (index + 1 < argv.length && !argv[index + 1].startsWith("-")) {
                locale = argv[index + 1];
                index += 1;
            }
            continue;
        }
        if (token.startsWith("--locale=")) {
            locale = token.slice("--locale=".length);
        }
    }
    return locale;
}

function formatParseError(error, t) {
    if (error?.code === "ERR_PARSE_ARGS_UNKNOWN_OPTION") {
        return t("cli.error.unknownOption");
    }
    if (error?.code === "ERR_PARSE_ARGS_INVALID_OPTION_VALUE") {
        const rawMessage = String(error.message ?? "");
        if (rawMessage.includes("does not take an argument")) {
            return t("cli.error.unexpectedOptionValue");
        }
        return t("cli.error.missingOptionValue");
    }
    return t("cli.error.invalidArgs");
}

export function parseCliArgs(argv, env = process.env) {
    const explicitLocale = extractLocaleOption(argv);
    if (explicitLocale !== undefined && !VALID_LOCALES.has(explicitLocale)) {
        const fallbackLocale = detectLocale(undefined, env);
        const t = createTranslator(fallbackLocale);
        return {
            kind: "error",
            locale: fallbackLocale,
            t,
            message: t("cli.error.invalidLocale", {locale: explicitLocale}),
            helpCommand: "wherry --help",
        };
    }

    const resolvedLocale = detectLocale(explicitLocale, env);
    const t = createTranslator(resolvedLocale);

    if (argv.length === 0) {
        return {kind: "help", command: null, locale: resolvedLocale, t};
    }

    let parsed;
    try {
        parsed = parseArgs({
            args: argv,
            options: CLI_OPTIONS,
            allowPositionals: true,
            strict: true,
        });
    } catch (error) {
        return {
            kind: "error",
            locale: resolvedLocale,
            t,
            message: formatParseError(error, t),
            helpCommand: "wherry --help",
        };
    }

    const {values, positionals} = parsed;

    if (values.version) {
        return {kind: "version", locale: resolvedLocale, t};
    }

    if (values.help) {
        const command = VALID_COMMANDS.has(positionals[0]) ? positionals[0] : null;
        return {kind: "help", command, locale: resolvedLocale, t};
    }

    if (positionals.length === 0) {
        return {kind: "help", command: null, locale: resolvedLocale, t};
    }

    const [command, ...rest] = positionals;
    if (!VALID_COMMANDS.has(command)) {
        return {
            kind: "error",
            locale: resolvedLocale,
            t,
            message: t("cli.error.unknownCommand", {command}),
            helpCommand: "wherry --help",
        };
    }

    const helpCommand = `wherry ${command} --help`;

    if (values.config !== undefined && values.config.trim() === "") {
        return {
            kind: "error",
            locale: resolvedLocale,
            t,
            message: t("cli.error.emptyConfig"),
            helpCommand,
        };
    }

    if (command === "doctor" && values["dry-run"]) {
        return {
            kind: "error",
            locale: resolvedLocale,
            t,
            message: t("cli.error.doctorDryRun"),
            helpCommand,
        };
    }

    if (command === "rollback" && values["dry-run"]) {
        return {
            kind: "error",
            locale: resolvedLocale,
            t,
            message: t("cli.error.rollbackDryRun"),
            helpCommand,
        };
    }

    if (command !== "doctor" && values.remote) {
        return {
            kind: "error",
            locale: resolvedLocale,
            t,
            message: t("cli.error.remoteOnlyDoctor"),
            helpCommand,
        };
    }

    if (command === "doctor" && values.remote && rest.length === 0) {
        return {
            kind: "error",
            locale: resolvedLocale,
            t,
            message: t("cli.error.profileRequired"),
            helpCommand,
        };
    }

    if (command === "doctor" && values.config !== undefined && rest.length === 0) {
        return {
            kind: "error",
            locale: resolvedLocale,
            t,
            message: t("cli.error.configNeedsProfile"),
            helpCommand,
        };
    }

    if (command !== "doctor" && rest.length === 0) {
        return {
            kind: "error",
            locale: resolvedLocale,
            t,
            message: t("cli.error.profileRequired"),
            helpCommand,
        };
    }

    const maxPositionals = command === "rollback" ? 2 : 1;
    if (rest.length > maxPositionals) {
        return {
            kind: "error",
            locale: resolvedLocale,
            t,
            message: t("cli.error.tooManyArgs"),
            helpCommand,
        };
    }

    const runOptions = {
        command,
        profile: rest[0] ?? null,
        targetBackup: command === "rollback" ? (rest[1] ?? null) : null,
        dryRun: Boolean(values["dry-run"]),
        configPath: values.config,
        locale: explicitLocale ?? resolvedLocale,
        confirm: command === "doctor" ? false : !values.yes,
    };
    if (command === "doctor") {
        runOptions.remote = Boolean(values.remote);
    }

    return {
        kind: "run",
        locale: resolvedLocale,
        t,
        runOptions,
    };
}

export function formatUsage(t, command = null) {
    if (command === "deploy") {
        return [
            `wherry deploy - ${t("cli.command.deploy")}`,
            "",
            `${t("cli.usage")}:`,
            "  wherry deploy <profile> [options]",
            "",
            `${t("cli.options")}:`,
            `  --dry-run            ${t("cli.option.dryRun")}`,
            `  -c, --config <path>  ${t("cli.option.config")}`,
            `  --yes                ${t("cli.option.yes")}`,
            `  --locale <en|ko>     ${t("cli.option.locale")}`,
            `  -h, --help           ${t("cli.option.help")}`,
            "",
            `${t("cli.examples")}:`,
            "  wherry deploy prod --dry-run",
            "  wherry deploy prod",
            "  wherry deploy prod --yes",
        ].join("\n");
    }

    if (command === "rollback") {
        return [
            `wherry rollback - ${t("cli.command.rollback")}`,
            "",
            `${t("cli.usage")}:`,
            "  wherry rollback <profile> [backup] [options]",
            "",
            `${t("cli.options")}:`,
            `  -c, --config <path>  ${t("cli.option.config")}`,
            `  --yes                ${t("cli.option.yes")}`,
            `  --locale <en|ko>     ${t("cli.option.locale")}`,
            `  -h, --help           ${t("cli.option.help")}`,
            "",
            `${t("cli.examples")}:`,
            "  wherry rollback prod",
            "  wherry rollback prod my-app_20260410120000",
        ].join("\n");
    }

    if (command === "doctor") {
        return [
            `wherry doctor - ${t("cli.command.doctor")}`,
            "",
            `${t("cli.usage")}:`,
            "  wherry doctor [profile] [options]",
            "",
            `${t("cli.options")}:`,
            `  --remote             ${t("cli.option.remote")}`,
            `  -c, --config <path>  ${t("cli.option.config")}`,
            `  --locale <en|ko>     ${t("cli.option.locale")}`,
            `  -h, --help           ${t("cli.option.help")}`,
            "",
            `${t("cli.examples")}:`,
            "  wherry doctor",
            "  wherry doctor prod",
            "  wherry doctor prod --remote",
        ].join("\n");
    }

    return [
        `wherry - ${t("cli.tagline")}`,
        "",
        `${t("cli.usage")}:`,
        "  wherry deploy <profile> [options]",
        "  wherry rollback <profile> [backup] [options]",
        "  wherry doctor [profile] [options]",
        "",
        `${t("cli.commands")}:`,
        `  deploy <profile>              ${t("cli.command.deploy")}`,
        `  rollback <profile> [backup]   ${t("cli.command.rollback")}`,
        `  doctor [profile]              ${t("cli.command.doctor")}`,
        "",
        `${t("cli.options")}:`,
        `  --dry-run            ${t("cli.option.dryRun")}`,
        `  --remote             ${t("cli.option.remote")}`,
        `  -c, --config <path>  ${t("cli.option.config")}`,
        `  --yes                ${t("cli.option.yes")}`,
        `  --locale <en|ko>     ${t("cli.option.locale")}`,
        `  -h, --help           ${t("cli.option.help")}`,
        `  -v, --version        ${t("cli.option.version")}`,
        "",
        `${t("cli.examples")}:`,
        "  wherry deploy prod --dry-run",
        "  wherry deploy prod",
        "  wherry rollback prod",
        "  wherry rollback prod my-app_20260410120000",
        "  wherry doctor",
        "  wherry doctor prod --remote",
        "",
        `${t("cli.environment")}:`,
        `  WHERRY_LANG          ${t("cli.env.lang")}`,
        `  NO_COLOR             ${t("cli.env.noColor")}`,
        "",
        `${t("cli.exitCodes")}:`,
        `  0  ${t("cli.exit.0")}`,
        `  1  ${t("cli.exit.1")}`,
        `  2  ${t("cli.exit.2")}`,
        `  3  ${t("cli.exit.3")}`,
    ].join("\n");
}

export function getExitCode(runResult) {
    if (runResult?.ok) {
        return 0;
    }
    if (runResult?.stop?.kind === "unknown") {
        return 3;
    }
    return 1;
}

export async function runCli(argv, {
    runCommand = run,
    env = process.env,
    version = "0.0.0",
    stdout = process.stdout,
    stderr = process.stderr,
} = {}) {
    const parsed = parseCliArgs(argv, env);

    if (parsed.kind === "help") {
        stdout.write(`${formatUsage(parsed.t, parsed.command)}\n`);
        return 0;
    }

    if (parsed.kind === "version") {
        stdout.write(`wherry ${version}\n`);
        return 0;
    }

    if (parsed.kind === "error") {
        stderr.write(`${parsed.message}\n${parsed.t("cli.hintHelp", {command: parsed.helpCommand})}\n`);
        return 2;
    }

    try {
        const result = await runCommand(parsed.runOptions);
        return getExitCode(result);
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        stderr.write(`${parsed.t("cli.error.unexpected", {message})}\n`);
        return 1;
    }
}
