import {defaultTranslator} from "./lib/i18n.js";
import {StepStop, toStepStop} from "./lib/stop.js";

export function createFlowState({profile, command, dryRun, stepTitles}) {
    return {
        header: {profile, command, dryRun},
        steps: stepTitles.map(title => ({
            title,
            status: "pending",
            summary: [],
            detailLines: [],
            warnings: [],
            startedAt: null,
            endedAt: null,
        })),
        result: null,
    };
}

function markRemainingSkipped(state) {
    for (const stepState of state.steps) {
        if (stepState.status === "pending") {
            stepState.status = "skipped";
        }
    }
}

function createInterruptStop(t) {
    return new StepStop({kind: "abort", summary: t("runner.interrupted"), next: t("runner.interruptedNext")});
}

export async function runFlow({steps, ctx, state, renderer}) {
    const t = ctx.t ?? defaultTranslator;
    if (!ctx.t) {
        ctx.t = t;
    }
    const startedAt = Date.now();
    const stateOffset = state.steps.length - steps.length;
    const startedSteps = [];
    let interruptRequested = false;
    let currentStep = null;
    let currentStepState = null;
    let stop = null;

    function update() {
        renderer?.update?.(state);
    }

    function createReport(stepState) {
        return {
            summary(parts) {
                stepState.summary = parts;
                update();
            },
            detail(line) {
                stepState.detailLines = [line];
                update();
            },
            details(lines) {
                stepState.detailLines = lines;
                update();
            },
            warn(line, level = "warning") {
                stepState.warnings.push({line, level});
                update();
            },
        };
    }

    function handleInterrupt() {
        interruptRequested = true;
        if (currentStep?.critical) {
            currentStepState.detailLines = [currentStep.notice ?? t("runner.stopAfter", {title: currentStep.title})];
            update();
            return;
        }
        ctx.abortController?.abort();
    }

    process.on("SIGINT", handleInterrupt);

    try {
        for (const [index, step] of steps.entries()) {
            currentStep = step;
            currentStepState = state.steps[stateOffset + index];

            const skipped = (typeof step.skip === "function") ? step.skip(ctx) : step.skip;
            if (skipped) {
                currentStepState.status = "skipped";
                continue;
            }

            currentStepState.status = "running";
            currentStepState.startedAt = Date.now();
            startedSteps.push(step);
            update();

            try {
                await step.run(ctx, createReport(currentStepState));
                currentStepState.status = "done";
                currentStepState.endedAt = Date.now();
                currentStepState.detailLines = [];
            } catch (error) {
                // A child killed by our own abort is an interrupt, not a failure
                stop = (interruptRequested && !step.critical) ? createInterruptStop(t) : toStepStop(error);
                currentStepState.status = "failed";
                currentStepState.endedAt = Date.now();
                currentStepState.summary = [stop.summary];
                currentStepState.detailLines = stop.details;
                markRemainingSkipped(state);
                break;
            } finally {
                update();
            }

            if (interruptRequested && index < steps.length - 1) {
                stop = createInterruptStop(t);
                markRemainingSkipped(state);
                break;
            }
        }

        const outcome = {ok: stop === null, stop, elapsedMs: Date.now() - startedAt};
        const finishCommands = [];
        const finishWarnings = [];

        for (const step of startedSteps.toReversed()) {
            try {
                const result = await step.onFinish?.(ctx, outcome);
                finishCommands.push(...(result?.commands ?? []));
                finishWarnings.push(...(result?.warnings ?? []));
            } catch (error) {
                const message = (error instanceof Error) ? error.message : String(error);
                finishWarnings.push(`${step.title}: ${message}`);
            }
        }

        return {ok: outcome.ok, stop, elapsedMs: Date.now() - startedAt, finishCommands, finishWarnings};
    } finally {
        process.off("SIGINT", handleInterrupt);
    }
}
