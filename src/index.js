import {join} from "node:path";
import {loadConfig} from "./config/load.js";
import {createDeployFlow, createDoctorFlow, createDryRunFlow, createRollbackFlow} from "./flows.js";
import {createLogFile} from "./lib/exec.js";
import {createTranslator, detectLocale} from "./lib/i18n.js";
import {preparePreflight} from "./lib/preflight.js";
import {createCancelResult, createCompleteResult, createDoctorResult, createStopResult} from "./lib/result.js";
import {StepStop, toStepStop} from "./lib/stop.js";
import {createFlowState, runFlow} from "./runner.js";
import {askConfirm as defaultAskConfirm} from "./ui/prompt.js";
import {createRenderer} from "./ui/renderer.js";

export {StepStop, loadConfig, createFlowState, runFlow, createDeployFlow, createDoctorFlow, createDryRunFlow, createRollbackFlow};
export {createRenderer, detectLocale, createTranslator};

const FLOW_CREATORS = {deploy: createDeployFlow, rollback: createRollbackFlow};

function selectFlow({command, dryRun}, t) {
    if (command === "rollback" && dryRun) {
        throw new StepStop({kind: "abort", summary: t("run.rollbackDryRunUnsupported")});
    }
    if (dryRun) {
        return createDryRunFlow(t);
    }
    if (!Object.hasOwn(FLOW_CREATORS, command)) {
        throw new StepStop({kind: "abort", summary: t("run.unknownCommand", {command: String(command)})});
    }
    return FLOW_CREATORS[command](t);
}

async function runDoctor({
    profile = null,
    remote = false,
    cwd = process.cwd(),
    configPath,
    locale,
    renderer,
} = {}) {
    const resolvedLocale = detectLocale(locale);
    const t = createTranslator(resolvedLocale);
    const activeRenderer = renderer ?? createRenderer();
    const ctx = {
        locale: resolvedLocale,
        t,
        profile,
        command: "doctor",
        dryRun: false,
        remote: Boolean(remote),
        cwd,
        configPath,
        abortController: new AbortController(),
    };
    const state = createFlowState({profile: profile ?? null, command: "doctor", dryRun: false, stepTitles: []});
    state.header.remote = Boolean(remote);
    state.mode = "steps";
    let started = false;

    function finish(result) {
        state.result = result;
        if (!started) {
            activeRenderer.start(state);
        } else {
            activeRenderer.update(state);
        }
        activeRenderer.stop();
    }

    try {
        if (remote && !profile) {
            throw new StepStop({kind: "abort", summary: t("run.profileRequired")});
        }
        const steps = createDoctorFlow({profile, remote}, t);
        state.steps = createFlowState({
            profile: profile ?? null,
            command: "doctor",
            dryRun: false,
            stepTitles: steps.map(step => step.title),
        }).steps;

        activeRenderer.start(state);
        started = true;
        const flowResult = await runFlow({steps, ctx, state, renderer: activeRenderer, continueOnError: true});
        state.result = createDoctorResult(ctx, flowResult.elapsedMs, flowResult);
        activeRenderer.update(state);
        activeRenderer.stop();
        return {ok: flowResult.ok, cancelled: false, result: state.result, stop: flowResult.stop};
    } catch (error) {
        const stop = toStepStop(error);
        finish(createStopResult(ctx, stop, {includeDetails: true}));
        return {ok: false, cancelled: false, result: state.result, stop};
    }
}

export async function run({
    command,
    profile,
    targetBackup = null,
    dryRun = false,
    remote = false,
    cwd = process.cwd(),
    configPath,
    locale,
    confirm = true,
    renderer,
    askConfirm = defaultAskConfirm,
} = {}) {
    if (command === "doctor") {
        return runDoctor({profile: profile ?? null, remote, cwd, configPath, locale, renderer});
    }
    const resolvedLocale = detectLocale(locale);
    const t = createTranslator(resolvedLocale);
    const activeRenderer = renderer ?? createRenderer();
    const resolvedCommand = command ?? (dryRun ? "deploy" : undefined);
    const ctx = {
        locale: resolvedLocale,
        t,
        profile,
        command: resolvedCommand,
        dryRun,
        targetBackup,
        abortController: new AbortController(),
    };
    const state = createFlowState({profile: profile ?? "-", command: resolvedCommand ?? "-", dryRun, stepTitles: []});
    state.mode = "confirm";
    state.confirm = null;
    let started = false;

    function finish(result) {
        state.result = result;
        if (!started) {
            activeRenderer.start(state);
        } else {
            activeRenderer.update(state);
        }
        activeRenderer.stop();
    }

    try {
        if (!profile) {
            throw new StepStop({kind: "abort", summary: t("run.profileRequired")});
        }
        const steps = selectFlow({command: resolvedCommand, dryRun}, t);
        state.steps = createFlowState({profile, command: resolvedCommand, dryRun, stepTitles: steps.map(step => step.title)}).steps;

        const loadedConfig = await loadConfig({cwd, profile, configPath, locale: resolvedLocale});
        Object.assign(ctx, loadedConfig);
        state.header.target = loadedConfig.config.target;
        ctx.logFile = createLogFile(join(loadedConfig.configDir, "logs"), dryRun ? "dry-run" : resolvedCommand);

        const preflight = await preparePreflight(ctx);

        if (!dryRun && confirm) {
            state.confirm = preflight;
            activeRenderer.start(state);
            started = true;
            const {answer, reason} = await askConfirm(activeRenderer.renderPromptLine());
            activeRenderer.countInputLine();
            if (answer === null || answer.trim() !== profile) {
                const cancelResult = createCancelResult(ctx, reason === "non-tty");
                state.confirm = null;
                finish(cancelResult);
                return {ok: false, cancelled: true, result: state.result, stop: null};
            }
            state.confirm = null;
        }

        state.mode = "steps";
        if (started) {
            activeRenderer.update(state);
        } else {
            activeRenderer.start(state);
            started = true;
        }
        const flowResult = await runFlow({steps, ctx, state, renderer: activeRenderer});
        const {stop} = flowResult;
        const finishOptions = {finishCommands: flowResult.finishCommands, finishWarnings: flowResult.finishWarnings};
        state.result = stop
            ? createStopResult(ctx, stop, {elapsedMs: flowResult.elapsedMs, ...finishOptions})
            : createCompleteResult(ctx, flowResult.elapsedMs, finishOptions);
        activeRenderer.update(state);
        activeRenderer.stop();
        return {ok: flowResult.ok, cancelled: false, result: state.result, stop};
    } catch (error) {
        const stop = toStepStop(error);
        state.mode = "steps";
        state.confirm = null;
        finish(createStopResult(ctx, stop, {includeDetails: true}));
        return {ok: false, cancelled: false, result: state.result, stop};
    }
}

export function deploy(options) {
    return run({...options, command: "deploy", dryRun: false});
}

export function dryRun(options) {
    return run({...options, command: "deploy", dryRun: true});
}

export function rollback(options) {
    return run({...options, command: "rollback", dryRun: false});
}

export function doctor(options) {
    return runDoctor(options);
}
