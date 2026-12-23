import {spawn} from "node:child_process";
import {appendLog, createLineSplitter} from "./exec.js";
import {StepStop} from "./stop.js";

const BASE_SSH_OPTIONS = ["-o", "BatchMode=yes", "-o", "ConnectTimeout=10"];
const START_MARK = "__WHERRY_START__";
const DONE_MARK = "__WHERRY_DONE__";

export function shellQuote(value) {
    return `'${String(value).replaceAll("'", `'\\''`)}'`;
}

export function buildVars(vars) {
    return Object.entries(vars)
        .map(([name, value]) => `${name}=${shellQuote(value)}`)
        .join("\n");
}

export function parseServerOutput(stdout) {
    const pairs = [];
    for (const line of stdout.split("\n")) {
        const separatorIndex = line.indexOf("=");
        if (separatorIndex > 0) {
            pairs.push([line.slice(0, separatorIndex), line.slice(separatorIndex + 1)]);
        }
    }

    return {
        get(key) {
            const found = pairs.find(([pairKey]) => pairKey === key);
            return found ? found[1] : undefined;
        },
        all(key) {
            return pairs.filter(([pairKey]) => pairKey === key).map(([, value]) => value);
        },
    };
}

export function parseDoneMark(stdout) {
    const pattern = new RegExp(`^${DONE_MARK}:(\\d+)$`);
    for (const line of stdout.split("\n")) {
        const match = pattern.exec(line.trimEnd());
        if (match) {
            return {finished: true, code: Number(match[1])};
        }
    }
    return {finished: false, code: null};
}

function isMarkLine(line) {
    return line === START_MARK || parseDoneMark(line).finished;
}

export function buildSshOptions(sshConfig) {
    const options = [...BASE_SSH_OPTIONS];
    if (sshConfig.port != null) {
        options.push("-p", String(sshConfig.port));
    }
    if (sshConfig.key != null) {
        options.push("-i", sshConfig.key, "-o", "IdentitiesOnly=yes");
    }
    return options;
}

export function buildRsyncSsh(sshConfig) {
    // rsync -e splits on spaces, so options containing spaces must be quoted
    const options = buildSshOptions(sshConfig)
        .map(option => (option.includes(" ") ? shellQuote(option) : option));
    return `ssh ${options.join(" ")}`;
}

export function formatSshCommand(sshConfig, remoteArgs = []) {
    const parts = ["ssh"];
    if (sshConfig.port != null) {
        parts.push("-p", String(sshConfig.port));
    }
    if (sshConfig.key != null) {
        parts.push("-i", shellQuote(sshConfig.key));
    }
    parts.push(shellQuote(sshConfig.host), ...remoteArgs.map(shellQuote));
    return parts.join(" ");
}

function formatSshCopyIdCommand(sshConfig) {
    return formatSshCommand(sshConfig).replace(/^ssh/, "ssh-copy-id");
}

export function createSshFailureHelp(sshConfig, stderr, t) {
    const commands = [formatSshCommand(sshConfig)];
    if (/connect to host|Could not resolve hostname|timed out/i.test(stderr)) {
        return {next: t("ssh.connectHint"), commands};
    }
    if (/Host key verification failed/i.test(stderr)) {
        return {next: t("ssh.hostKeyHint"), commands};
    }
    // ssh-copy-id logs in with a password, so it cannot work on a server that only accepts keys
    if (/Permission denied \(.*(password|keyboard-interactive)/i.test(stderr)) {
        return {next: t("ssh.registerKeyHint"), commands: [formatSshCopyIdCommand(sshConfig)]};
    }
    if (/Permission denied/i.test(stderr)) {
        return {next: t("ssh.authHint"), commands};
    }
    if (/(bash|base64).*(not found|no such file)/i.test(stderr) || /(not found|command not found).*(bash|base64)/i.test(stderr)) {
        return {next: t("ssh.toolsHint"), commands};
    }
    return {next: t("ssh.checkKey"), commands};
}

export function wrapServerScript(script) {
    // The subshell keeps the DONE mark printing even if the script calls exit
    return `echo ${START_MARK}\ntrap '' HUP PIPE\n(\n${script}\n)\nrc=$?\necho "${DONE_MARK}:\${rc}"`;
}

export function runServerScript(ctx, script, {detached = false, onLine} = {}) {
    return new Promise(resolve => {
        const sshConfig = ctx.config.ssh;
        const fullScript = wrapServerScript(script);
        const encodedScript = Buffer.from(fullScript).toString("base64");
        const remoteCommand = `echo ${encodedScript} | base64 -d | bash`;

        appendLog(ctx, `$ ssh ${sshConfig.host}\n${script}\n`);

        let stdout = "";
        let stderr = "";
        let settled = false;
        const splitter = createLineSplitter(line => {
            if (!isMarkLine(line)) {
                onLine?.(line);
            }
        });

        function settle(code) {
            if (settled) {
                return;
            }
            settled = true;
            splitter.flush();

            const lines = stdout.split("\n");
            const started = lines.includes(START_MARK);
            const done = parseDoneMark(stdout);
            const cleanStdout = lines.filter(line => !isMarkLine(line)).join("\n");
            resolve({
                code: done.finished && code === 0 ? done.code : code,
                stdout: cleanStdout,
                stderr,
                started,
                finished: done.finished,
            });
        }

        // Detached keeps critical steps out of the terminal's Ctrl+C process group
        const child = spawn("ssh", [...buildSshOptions(sshConfig), sshConfig.host, remoteCommand], {
            detached,
            stdio: ["ignore", "pipe", "pipe"],
            signal: detached ? undefined : ctx.abortController?.signal,
        });

        child.stdout.on("data", chunk => {
            const text = chunk.toString();
            stdout += text;
            appendLog(ctx, text);
            splitter.push(text);
        });
        child.stderr.on("data", chunk => {
            const text = chunk.toString();
            stderr += text;
            appendLog(ctx, text);
        });
        child.on("error", error => {
            stderr += error.message;
            settle(255);
        });
        child.on("close", code => {
            settle(code ?? 255);
        });
    });
}

export function requireFinished(ctx, result, {critical = false, recoveryCommands = []} = {}) {
    const sshConfig = ctx.config.ssh;
    const errorLines = result.stderr.split("\n").filter(line => line.trim() !== "");

    if (!result.started) {
        throw new StepStop({
            kind: "fail",
            summary: ctx.t("ssh.connectionFailed"),
            details: [sshConfig.host, ...errorLines.slice(-3)],
            ...createSshFailureHelp(sshConfig, result.stderr, ctx.t),
        });
    }

    if (result.finished) {
        return;
    }

    if (critical) {
        throw new StepStop({
            kind: "unknown",
            summary: ctx.t("ssh.noResult"),
            next: ctx.t("ssh.checkState"),
            commands: recoveryCommands,
        });
    }

    throw new StepStop({
        kind: "fail",
        summary: ctx.t("ssh.connectionLost"),
        next: ctx.t("ssh.checkConnection"),
    });
}
