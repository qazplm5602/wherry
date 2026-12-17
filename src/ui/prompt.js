import {createInterface} from "node:readline/promises";

// Passing the prompt text to readline keeps it intact when backspace redraws the line
export async function askConfirmation(promptText) {
    if (!process.stdin.isTTY || !process.stdout.isTTY) {
        return {answer: null, reason: "non-tty"};
    }

    const abortController = new AbortController();
    const readline = createInterface({input: process.stdin, output: process.stdout, terminal: true});
    readline.on("SIGINT", () => abortController.abort());

    try {
        const answer = await readline.question(promptText, {signal: abortController.signal});
        return {answer, reason: null};
    } catch {
        return {answer: null, reason: "interrupt"};
    } finally {
        readline.close();
    }
}
