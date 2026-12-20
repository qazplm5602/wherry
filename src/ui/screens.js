import {colorize} from "./colors.js";

const SPINNER_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
const SPINNER_INTERVAL_MS = 80;
const CONTENT_WIDTH = 64;
const CONFIRM_LABEL_WIDTH = 6;
const FINISHED_STATUSES = ["done", "warn", "failed", "skipped"];
const BADGE_COLORS = {green: "badgeGreen", yellow: "badgeYellow", red: "badgeRed", gray: "badgeGray"};
const ANSI_PATTERN = /\x1b\[[0-9;?]*[A-Za-z]/y;
const ANSI_GLOBAL_PATTERN = /\x1b\[[0-9;?]*[A-Za-z]/g;
const GIT_STATUS_PATTERN = /^([ MADRCU?!]{2}) (.+)$/;

function getCharWidth(codePoint) {
    if (codePoint >= 0x300 && codePoint <= 0x36f) {
        return 0;
    }

    const isWide = (codePoint >= 0x1100 && codePoint <= 0x115f)
        || (codePoint >= 0x2e80 && codePoint <= 0xa4cf)
        || (codePoint >= 0xac00 && codePoint <= 0xd7a3)
        || (codePoint >= 0xf900 && codePoint <= 0xfaff)
        || (codePoint >= 0xfe30 && codePoint <= 0xfe6f)
        || (codePoint >= 0xff00 && codePoint <= 0xff60)
        || (codePoint >= 0xffe0 && codePoint <= 0xffe6)
        || (codePoint >= 0x1f300 && codePoint <= 0x1faff);
    return isWide ? 2 : 1;
}

export function getDisplayWidth(text) {
    const plainText = text.replace(ANSI_GLOBAL_PATTERN, "");
    let width = 0;
    for (const char of plainText) {
        width += getCharWidth(char.codePointAt(0));
    }
    return width;
}

export function truncateToWidth(text, maxWidth) {
    if (getDisplayWidth(text) <= maxWidth) {
        return text;
    }

    const limit = maxWidth - 1;
    let result = "";
    let width = 0;
    let index = 0;

    while (index < text.length) {
        ANSI_PATTERN.lastIndex = index;
        const ansiMatch = ANSI_PATTERN.exec(text);
        if (ansiMatch) {
            result += ansiMatch[0];
            index += ansiMatch[0].length;
            continue;
        }

        const char = String.fromCodePoint(text.codePointAt(index));
        const nextWidth = getCharWidth(char.codePointAt(0));
        if (width + nextWidth > limit) {
            break;
        }
        result += char;
        width += nextWidth;
        index += char.length;
    }

    return `${result}…\x1b[0m`;
}

function padToWidth(text, width) {
    const padding = Math.max(width - getDisplayWidth(text), 0);
    return text + " ".repeat(padding);
}

function renderParts(parts, separator = "") {
    const pieces = parts.map(part => {
        if (typeof part === "string") {
            return part;
        }
        return colorize(part.tone, part.text);
    });
    return pieces.join(separator);
}

function renderSummary(parts) {
    return renderParts(parts, colorize("gray", " · "));
}

function formatPlainSummary(parts) {
    return parts.map(part => (typeof part === "string") ? part : part.text).join(" · ");
}

function formatDuration(milliseconds) {
    const seconds = milliseconds / 1000;
    if (seconds < 60) {
        return `${seconds.toFixed(1)}s`;
    }
    const minutes = Math.floor(seconds / 60);
    const restSeconds = Math.floor(seconds % 60);
    return `${minutes}m ${restSeconds}s`;
}

function formatDetailLine(line) {
    const statusMatch = GIT_STATUS_PATTERN.exec(line);
    if (!statusMatch) {
        return colorize("dim", line);
    }

    const [, status, fileName] = statusMatch;
    const statusColor = status.includes("?") ? "red" : "yellow";
    return `${colorize(statusColor, status)} ${colorize("dim", fileName)}`;
}

export function renderHeaderLine(state) {
    const {profile, command, dryRun, remote, target} = state.header;
    const parts = [];
    if (profile) {
        parts.push(String(profile).toUpperCase());
    }
    parts.push(command === "doctor" ? (profile ? "doctor" : "DOCTOR") : command);
    if (dryRun) {
        parts.push("dry-run");
    } else if (command === "doctor" && remote) {
        parts.push("remote");
    }
    const label = parts.join(" ");
    const badgeColor = (dryRun || command === "doctor") ? "badgeGray" : "badgeRed";
    const targetText = target ? `   ${colorize("yellow", target)}` : "";
    return ` ${colorize(badgeColor, ` ${label} `)}${targetText}`;
}

function renderDivider() {
    return colorize("gray", "─".repeat(CONTENT_WIDTH));
}

function renderSymbol(status, now) {
    if (status === "done") {
        return colorize("green", "✔");
    }
    if (status === "warn") {
        return colorize("yellow", "!");
    }
    if (status === "failed") {
        return colorize("red", "✘");
    }
    if (status === "running") {
        const frameIndex = Math.floor(now / SPINNER_INTERVAL_MS) % SPINNER_FRAMES.length;
        return colorize("cyan", SPINNER_FRAMES[frameIndex]);
    }
    if (status === "skipped") {
        return colorize("gray", "-");
    }
    return colorize("gray", "○");
}

function renderTitle(step) {
    if (step.status === "running") {
        return colorize("boldCyan", step.title);
    }
    if (step.status === "warn") {
        return colorize("boldYellow", step.title);
    }
    if (step.status === "failed") {
        return colorize("boldRed", step.title);
    }
    if (step.status === "skipped") {
        return colorize("skipped", step.title);
    }
    if (step.status === "pending") {
        return colorize("gray", step.title);
    }
    return step.title;
}

function renderDuration(step, now) {
    if (step.startedAt === null) {
        return "";
    }
    if (step.status === "running") {
        return formatDuration(now - step.startedAt);
    }
    if (step.endedAt === null) {
        return "";
    }
    return formatDuration(step.endedAt - step.startedAt);
}

export function renderStepLine(step, {now, titleWidth}) {
    const effectiveTitleWidth = titleWidth ?? getDisplayWidth(step.title) + 2;
    const titleText = renderTitle(step) + " ".repeat(Math.max(effectiveTitleWidth - getDisplayWidth(step.title), 0));

    let summaryText = "";
    if (step.status === "failed") {
        summaryText = colorize("red", formatPlainSummary(step.summary));
    } else if (step.status === "warn") {
        summaryText = colorize("yellow", formatPlainSummary(step.summary));
    } else {
        summaryText = renderSummary(step.summary);
    }

    const leftText = ` ${renderSymbol(step.status, now)} ${titleText}${summaryText}`;
    const durationText = renderDuration(step, now);
    if (durationText === "") {
        return leftText;
    }

    const padding = Math.max(CONTENT_WIDTH - getDisplayWidth(leftText) - getDisplayWidth(durationText), 2);
    return `${leftText}${" ".repeat(padding)}${colorize("gray", durationText)}`;
}

function renderDetailLines(step) {
    const lines = [];
    const gutter = `   ${colorize("gray", "│")} `;

    if (step.status === "running" || step.status === "failed") {
        for (const detailLine of step.detailLines) {
            lines.push(`${gutter}${formatDetailLine(detailLine)}`);
        }
    }
    for (const warning of step.warnings) {
        const warningColor = (warning.level === "danger") ? "red" : "yellow";
        lines.push(`${gutter}${colorize(warningColor, warning.line)}`);
    }

    return lines;
}

function renderStepLines(steps, now) {
    const titleWidth = Math.max(0, ...steps.map(step => getDisplayWidth(step.title))) + 2;
    const lines = [];
    for (const step of steps) {
        lines.push(renderStepLine(step, {now, titleWidth}));
        lines.push(...renderDetailLines(step));
    }
    return lines;
}

function renderConfirmRows(confirm) {
    const lines = [];
    const indent = " ".repeat(1 + CONFIRM_LABEL_WIDTH + 2);

    for (const row of confirm.rows) {
        const labelText = colorize("gray", padToWidth(row.label, CONFIRM_LABEL_WIDTH));
        lines.push(` ${labelText}  ${renderParts(row.parts)}`);
        for (const extra of (row.extra ?? [])) {
            lines.push(`${indent}${renderParts(extra)}`);
        }
    }

    return lines;
}

export function renderResultLines(result) {
    const badgeText = ` ${result.badge} `;
    const badgeWidth = getDisplayWidth(badgeText);
    const elapsedText = (result.elapsedMs === null || result.elapsedMs === undefined)
        ? ""
        : `  ${colorize("gray", formatDuration(result.elapsedMs))}`;
    const lines = [` ${colorize(BADGE_COLORS[result.tone], badgeText)}  ${result.message}${elapsedText}`];

    for (const line of result.lines) {
        const labelText = colorize("gray", padToWidth(line.label, badgeWidth));
        const bodyText = line.tone ? colorize(line.tone, line.text) : line.text;
        lines.push(` ${labelText}  ${bodyText}`);
    }

    return lines;
}

export function isAwaitingInput(state) {
    return state.mode === "confirm" && state.confirm !== null && state.result === null;
}

function renderMiddle(state, now) {
    if (state.mode === "confirm") {
        if (state.confirm === null) {
            return [];
        }
        return renderConfirmRows(state.confirm);
    }
    return renderStepLines(state.steps, now);
}

function renderBottom(state) {
    if (state.result !== null) {
        return renderResultLines(state.result);
    }
    if (state.mode === "confirm" && state.confirm !== null) {
        return [` ${renderParts(state.confirm.prompt)}`];
    }
    return [];
}

export function renderPlainStep(step) {
    const lines = [renderStepLine(step, {now: Date.now()})];
    if (step.status === "failed" || step.status === "warn") {
        lines.push(...renderDetailLines(step));
    }
    return lines;
}

export function isFinishedStatus(status) {
    return FINISHED_STATUSES.includes(status);
}

export function renderScreen(state, {width, now, isTty}) {
    const middleLines = renderMiddle(state, now);
    const bottomLines = renderBottom(state);
    const lines = [renderHeaderLine(state), renderDivider()];

    lines.push(...middleLines);
    if (bottomLines.length > 0) {
        if (middleLines.length > 0) {
            lines.push(renderDivider());
        }
        lines.push(...bottomLines);
    }

    if (isTty && width) {
        return lines.map(line => truncateToWidth(line, width));
    }
    return lines;
}
