import {isAwaitingInput, isFinishedStatus, renderHeaderLine, renderPlainStep, renderResultLines, renderScreen} from "./screens.js";

const REDRAW_INTERVAL_MS = 80;

export function createRenderer() {
    const isTty = Boolean(process.stdout.isTTY);
    let state = null;
    let printedLineCount = 0;
    let timer = null;
    let started = false;
    let appliedMode = null;
    let cursorHidden = false;
    let headerPrinted = false;
    let resultPrinted = false;
    const printedStepIndexes = new Set();

    function draw() {
        if (state === null) {
            return;
        }

        const screenLines = renderScreen(state, {width: process.stdout.columns, now: Date.now(), isTty: true});
        // readline draws the prompt line while awaiting input
        const lines = isAwaitingInput(state) ? screenLines.slice(0, -1) : screenLines;
        const moveUp = (printedLineCount > 0) ? `\x1b[${printedLineCount}F` : "";

        process.stdout.write(`${moveUp}\x1b[0J${lines.join("\n")}\n`);
        printedLineCount = lines.length;
    }

    function printPlain() {
        const lines = [];

        if (!headerPrinted) {
            headerPrinted = true;
            lines.push(renderHeaderLine(state));
        }

        state.steps.forEach((step, index) => {
            const alreadyPrinted = printedStepIndexes.has(index);
            if (alreadyPrinted || !isFinishedStatus(step.status)) {
                return;
            }
            printedStepIndexes.add(index);
            lines.push(...renderPlainStep(step));
        });

        if (state.result !== null && !resultPrinted) {
            resultPrinted = true;
            lines.push(...renderResultLines(state.result));
        }

        if (lines.length > 0) {
            process.stdout.write(`${lines.join("\n")}\n`);
        }
    }

    function restoreCursor() {
        process.stdout.write("\x1b[?25h");
    }

    // readline owns the cursor and the prompt line while confirming
    function applyMode() {
        if (state.mode === appliedMode) {
            return;
        }
        appliedMode = state.mode;
        if (state.mode === "confirm") {
            clearInterval(timer);
            timer = null;
            restoreCursor();
            cursorHidden = false;
        } else {
            process.stdout.write("\x1b[?25l");
            cursorHidden = true;
            timer = setInterval(draw, REDRAW_INTERVAL_MS);
        }
    }

    return {
        start(initialState) {
            state = initialState;
            if (!isTty) {
                printPlain();
                return;
            }

            if (!started) {
                started = true;
                process.on("exit", restoreCursor);
            }
            applyMode();
            draw();
        },
        update(nextState) {
            state = nextState;
            if (isTty) {
                applyMode();
                draw();
            } else {
                printPlain();
            }
        },
        renderPromptLine() {
            const screenLines = renderScreen(state, {width: process.stdout.columns, now: Date.now(), isTty: true});
            return screenLines.at(-1);
        },
        // The echoed input line must be erased by the next redraw
        countInputLine() {
            printedLineCount += 1;
        },
        stop() {
            clearInterval(timer);
            timer = null;
            started = false;
            appliedMode = null;
            process.off("exit", restoreCursor);
            if (cursorHidden) {
                restoreCursor();
                cursorHidden = false;
            }
        },
    };
}
