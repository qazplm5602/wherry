import assert from "node:assert/strict";
import {mkdtempSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {test} from "node:test";
import {createDeployFlow, createDryRunFlow, createRollbackFlow} from "../src/flows.js";
import {createTranslator} from "../src/lib/i18n.js";
import {createCancelResult, createCompleteResult, createStopResult} from "../src/lib/result.js";
import {StepStop} from "../src/lib/stop.js";
import {run} from "../src/index.js";
import {createFlowState, runFlow} from "../src/runner.js";
import {createRenderer} from "../src/ui/renderer.js";
import {getDisplayWidth, renderScreen, truncateToWidth} from "../src/ui/screens.js";

const en = createTranslator("en");
const ko = createTranslator("ko");

function createCtx(overrides = {}) {
    return {t: en, profile: "prod", command: "deploy", dryRun: false, config: {target: "/srv/app"}, ...overrides};
}

test("getDisplayWidth handles ASCII, Hangul and ANSI", () => {
    assert.equal(getDisplayWidth("abc"), 3);
    assert.equal(getDisplayWidth("배포"), 4);
    assert.equal(getDisplayWidth("\x1b[31mab\x1b[0m"), 2);
});

test("truncateToWidth shortens wide text", () => {
    assert.equal(truncateToWidth("abc", 5), "abc");
    const cut = truncateToWidth("배포배포배포", 7);
    assert.ok(getDisplayWidth(cut) <= 7);
    assert.ok(cut.includes("…"));
});

test("renderScreen renders confirm, steps and result", () => {
    const state = createFlowState({profile: "prod", command: "deploy", dryRun: false, stepTitles: ["One", "Two"]});
    state.mode = "confirm";
    state.confirm = {rows: [{label: "target", parts: ["/srv/app"]}], prompt: ["Type prod: "]};
    const confirmText = renderScreen(state, {width: 80, now: 0, isTty: false}).join("\n");
    assert.match(confirmText, /PROD deploy/);
    assert.match(confirmText, /\/srv\/app/);
    assert.match(confirmText, /Type prod/);

    state.mode = "steps";
    state.confirm = null;
    state.steps[0].status = "done";
    const stepsText = renderScreen(state, {width: 80, now: 0, isTty: false}).join("\n");
    assert.match(stepsText, /One/);
    assert.match(stepsText, /Two/);

    state.result = {badge: "Deploy complete", tone: "green", message: "ok", elapsedMs: 1500, lines: [{label: "", text: "command"}]};
    const resultText = renderScreen(state, {width: 80, now: 0, isTty: false}).join("\n");
    assert.match(resultText, /Deploy complete/);
    assert.match(resultText, /1\.5s/);
});

test("flows have the expected order and localized titles", () => {
    assert.deepEqual(createDeployFlow().map(step => step.id),
        ["git", "build", "verify-artifact", "prepare", "upload", "backup", "swap", "after", "health"]);
    assert.deepEqual(createDryRunFlow().map(step => step.id),
        ["git", "build", "verify-artifact", "prepare", "upload", "backup", "swap", "after", "health"]);
    assert.deepEqual(createRollbackFlow().map(step => step.id),
        ["prepare", "find-backup", "backup", "swap", "after", "health"]);
    assert.equal(createDeployFlow(en)[1].title, "Build");
    assert.equal(createDeployFlow(ko)[1].title, "빌드");
    assert.equal(createRollbackFlow(ko)[1].title, "백업 찾기");
    assert.equal(createDryRunFlow(ko).at(-1).skip, true);
    assert.equal(createDryRunFlow(ko).at(-1).title, "헬스 체크");
});

test("createCancelResult", () => {
    assert.equal(createCancelResult(createCtx(), false).message, "Nothing was run");
    assert.match(createCancelResult(createCtx(), true).message, /Confirmation needs a terminal/);
    assert.equal(createCancelResult(createCtx({t: ko}), false).badge, "배포 취소");
});

test("createStopResult includes finish commands", () => {
    const stop = new StepStop({kind: "abort", summary: "s", details: ["d"], next: "n", commands: ["fix"]});
    const result = createStopResult(createCtx(), stop, {includeDetails: true, finishCommands: ["unlock"], finishWarnings: ["w"]});
    assert.equal(result.tone, "yellow");
    assert.equal(result.message, "n");
    assert.deepEqual(result.lines.map(line => line.text), ["d", "fix", "w", "unlock"]);
    const failedResult = createStopResult(createCtx(), new StepStop({kind: "fail", summary: "boom"}));
    assert.equal(failedResult.tone, "red");
    assert.equal(failedResult.badge, "Deploy failed");
});

test("createCompleteResult for dry-run, deploy and rollback", () => {
    const dryRunResult = createCompleteResult(createCtx({dryRun: true}), 10);
    assert.equal(dryRunResult.badge, "Dry-run complete");
    assert.equal(dryRunResult.message, "The server was not changed");

    const deployResult = createCompleteResult(createCtx({git: {branch: "main", commit: "abc"}, backupName: "app_1"}), 10,
        {finishCommands: ["unlock"]});
    assert.equal(deployResult.message, "Deployed main@abc");
    assert.deepEqual(deployResult.lines.map(line => line.text), ["app_1", "unlock"]);

    const rollbackResult = createCompleteResult(createCtx({command: "rollback", rollbackTarget: {name: "app_2"}}), 10);
    assert.equal(rollbackResult.message, "Rolled back to app_2");
    assert.equal(rollbackResult.lines[0].text, "none");
});

function createMockRenderer() {
    const calls = [];
    return {
        calls,
        start: () => calls.push("start"),
        update: () => calls.push("update"),
        renderPromptLine: () => "prompt",
        countInputLine: () => calls.push("count"),
        stop: () => calls.push("stop"),
    };
}

test("run reports a config error without exiting", async () => {
    const cwd = mkdtempSync(join(tmpdir(), "wherry-"));
    const renderer = createMockRenderer();
    const outcome = await run({command: "deploy", profile: "prod", cwd, locale: "en", renderer, askConfirmation: async () => ({answer: "prod"})});
    assert.equal(outcome.ok, false);
    assert.equal(outcome.cancelled, false);
    assert.equal(outcome.stop.kind, "abort");
    assert.equal(outcome.result.badge, "Deploy aborted");
    assert.ok(renderer.calls.includes("stop"));
});

test("run cancels when the profile name does not match", async () => {
    const cwd = mkdtempSync(join(tmpdir(), "wherry-"));
    writeFileSync(join(cwd, "wherry.config.json"), JSON.stringify({source: "dist"}));
    writeFileSync(join(cwd, ".env.prod"), "SSH_HOST=example.com\nTARGET_PATH=/srv/app\nBACKUP_DIR=/srv/backups\n");
    const renderer = createMockRenderer();
    const outcome = await run({command: "deploy", profile: "prod", cwd, locale: "en", renderer, askConfirmation: async () => ({answer: "nope"})});
    assert.equal(outcome.ok, false);
    assert.equal(outcome.cancelled, true);
    assert.equal(outcome.stop, null);
    assert.equal(outcome.result.badge, "Deploy cancelled");
});

test("run rejects unknown commands and missing profile", async () => {
    const renderer = createMockRenderer();
    const unknownResult = await run({command: "nope", profile: "prod", renderer});
    assert.equal(unknownResult.stop.kind, "abort");
    const missingProfileResult = await run({command: "deploy", renderer});
    assert.equal(missingProfileResult.stop.kind, "abort");
});

async function runWithRealRenderer(steps, ctx) {
    const state = createFlowState({profile: "prod", command: ctx.command, dryRun: ctx.dryRun, stepTitles: steps.map(step => step.title)});
    const renderer = createRenderer();
    const written = [];
    const originalWrite = process.stdout.write;
    process.stdout.write = chunk => {
        written.push(String(chunk));
        return true;
    };
    let screen;
    try {
        renderer.start(state);
        const outcome = await runFlow({steps, ctx, state, renderer});
        assert.equal(state.result, null);
        state.result = outcome.stop
            ? createStopResult(ctx, outcome.stop, {elapsedMs: outcome.elapsedMs})
            : createCompleteResult(ctx, outcome.elapsedMs);
        renderer.update(state);
        renderer.stop();
        screen = renderScreen(state, {width: 80, now: Date.now(), isTty: false}).join("\n");
    } finally {
        process.stdout.write = originalWrite;
    }
    return {state, screen, output: written.join("")};
}

test("real renderer + runFlow + result + renderScreen: complete", async () => {
    const steps = [{id: "a", title: "Alpha", run: async () => {}}];
    const {state, screen, output} = await runWithRealRenderer(steps, createCtx());
    assert.equal(state.result.badge, "Deploy complete");
    assert.match(screen, /Deploy complete/);
    assert.match(output, /Deploy complete/);
    assert.equal(output.match(/Deploy complete/g).length, 1);
});

test("real renderer + runFlow + result + renderScreen: stop", async () => {
    const steps = [{id: "a", title: "Alpha", run: async () => {
        throw new StepStop({kind: "fail", summary: "boom"});
    }}];
    const {state, screen, output} = await runWithRealRenderer(steps, createCtx());
    assert.equal(state.result.badge, "Deploy failed");
    assert.match(screen, /Deploy failed/);
    assert.match(output, /Deploy failed/);
});

test("runFlow removes its SIGINT listener even when update throws", async () => {
    const before = process.listenerCount("SIGINT");
    const state = createFlowState({profile: "prod", command: "deploy", dryRun: false, stepTitles: ["A"]});
    const renderer = {update() {
        throw new Error("render boom");
    }};
    await assert.rejects(runFlow({steps: [{id: "a", title: "A", run: async () => {}}], ctx: createCtx(), state, renderer}), /render boom/);
    assert.equal(process.listenerCount("SIGINT"), before);
});

test("run rejects rollback with dry-run", async () => {
    const renderer = createMockRenderer();
    const outcome = await run({command: "rollback", profile: "prod", dryRun: true, locale: "en", renderer});
    assert.equal(outcome.ok, false);
    assert.equal(outcome.stop.kind, "abort");
    assert.equal(outcome.stop.summary, "Dry-run is not supported for rollback");
});
