const CODES = {
    gray: "90",
    red: "31",
    green: "32",
    yellow: "33",
    cyan: "36",
    bold: "1",
    dim: "2",
    boldRed: "1;31",
    boldYellow: "1;33",
    boldCyan: "1;36",
    skipped: "90;9",
    badgeRed: "1;37;41",
    badgeGreen: "1;30;42",
    badgeYellow: "1;30;43",
    badgeGray: "1;37;100",
    muted: "90",
    command: "36",
    strong: "1",
};

function isColorEnabled() {
    return Boolean(process.stdout.isTTY) && process.env.NO_COLOR === undefined;
}

export function colorize(name, text) {
    const code = CODES[name];
    if (!isColorEnabled() || code === undefined) {
        return text;
    }
    return `\x1b[${code}m${text}\x1b[0m`;
}
