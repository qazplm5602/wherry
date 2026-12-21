import {spawn} from "node:child_process";
import {appendFileSync, mkdirSync, readdirSync, statSync, unlinkSync, writeFileSync} from "node:fs";
import {join} from "node:path";

function padTwoDigits(value) {
    return String(value).padStart(2, "0");
}

export function maskSecrets(text, secrets) {
    const sorted = (secrets ?? [])
        .filter(secret => typeof secret === "string" && secret !== "")
        .sort((left, right) => right.length - left.length);

    let masked = text;
    for (const secret of sorted) {
        masked = masked.replaceAll(secret, "[REDACTED]");
    }
    return masked;
}

export function appendLog(ctx, text) {
    if (ctx.logFile) {
        appendFileSync(ctx.logFile, maskSecrets(text, ctx.secrets));
    }
}

// log.dir may point at a shared directory, so only prune files that match our own naming
const WHERRY_LOG_PATTERN = /^[a-z-]+-\d{8}-\d{6}\.log$/;

export function createLogFile(logDir, commandName, keepCount) {
    mkdirSync(logDir, {recursive: true});

    const now = new Date();
    const datePart = `${now.getFullYear()}${padTwoDigits(now.getMonth() + 1)}${padTwoDigits(now.getDate())}`;
    const timePart = `${padTwoDigits(now.getHours())}${padTwoDigits(now.getMinutes())}${padTwoDigits(now.getSeconds())}`;
    const logFile = join(logDir, `${commandName}-${datePart}-${timePart}.log`);
    writeFileSync(logFile, "");

    // keepCount is required: an undefined one would slice(0) and prune every log
    if (keepCount === null) {
        return logFile;
    }

    const entries = readdirSync(logDir)
        .filter(fileName => WHERRY_LOG_PATTERN.test(fileName))
        .map(fileName => ({path: join(logDir, fileName), modifiedAt: statSync(join(logDir, fileName)).mtimeMs}))
        .sort((left, right) => right.modifiedAt - left.modifiedAt);
    for (const entry of entries.slice(keepCount)) {
        if (entry.path !== logFile) {
            unlinkSync(entry.path);
        }
    }

    return logFile;
}

export function tailLines(text, count) {
    const lines = text.split(/\r?\n/).filter(line => line.trim() !== "");
    return lines.slice(-count);
}

export function createLineSplitter(onLine) {
    let rest = "";

    function emit(part) {
        const line = part.trimEnd();
        if (line.length > 0) {
            onLine(line);
        }
    }

    return {
        push(chunk) {
            rest += chunk;
            const parts = rest.split(/\r\n|\n|\r/);
            rest = parts.pop();
            for (const part of parts) {
                emit(part);
            }
        },
        flush() {
            emit(rest);
            rest = "";
        },
    };
}

export function runLocal(ctx, command, args, {onLine, cwd} = {}) {
    return new Promise(resolve => {
        appendLog(ctx, `$ ${command} ${args.join(" ")}\n`);

        let output = "";
        let stdout = "";
        let settled = false;
        const splitter = createLineSplitter(line => onLine?.(line));
        const env = {...process.env, NO_COLOR: "1"};
        delete env.FORCE_COLOR;

        function settle(code) {
            if (settled) {
                return;
            }
            settled = true;
            splitter.flush();
            resolve({code, output, stdout});
        }

        const child = spawn(command, args, {
            cwd,
            env,
            stdio: ["ignore", "pipe", "pipe"],
            signal: ctx.abortController?.signal,
        });

        child.stdout.on("data", chunk => {
            const text = chunk.toString();
            stdout += text;
            output += text;
            appendLog(ctx, text);
            splitter.push(text);
        });
        child.stderr.on("data", chunk => {
            const text = chunk.toString();
            output += text;
            appendLog(ctx, text);
            splitter.push(text);
        });
        child.on("error", error => {
            output += error.message;
            appendLog(ctx, `${error.message}\n`);
            settle(127);
        });
        child.on("close", code => {
            settle(code ?? 1);
        });
    });
}
