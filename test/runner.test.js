import assert from "node:assert/strict";
import {test} from "node:test";
import {StepStop} from "../src/lib/stop.js";
import {createFlowState, runFlow} from "../src/runner.js";

function makeStep(id, overrides = {}) {
    return {id, title: id, critical: false, run() {}, ...overrides};
}

function setup(steps) {
    const state = createFlowState({profile: "p", command: "deploy", dryRun: false, stepTitles: steps.map(step => step.title)});
    return {state, ctx: {abortController: new AbortController()}};
}

function statuses(state) {
    return state.steps.map(step => step.status);
}

test("runs steps in order", async () => {
    const calls = [];
    const steps = [makeStep("a", {run() { calls.push("a"); }}), makeStep("b", {run() { calls.push("b"); }})];
    const {state, ctx} = setup(steps);
    const result = await runFlow({steps, ctx, state});
    assert.equal(result.ok, true);
    assert.deepEqual(calls, ["a", "b"]);
    assert.deepEqual(statuses(state), ["done", "done"]);
});

test("skip as boolean and function", async () => {
    const steps = [makeStep("a", {skip: true}), makeStep("b", {skip: () => true}), makeStep("c")];
    const {state, ctx} = setup(steps);
    await runFlow({steps, ctx, state, renderer: {update() {}, stop() {}}});
    assert.deepEqual(statuses(state), ["skipped", "skipped", "done"]);
});

for (const kind of ["abort", "fail", "unknown"]) {
    test(`StepStop ${kind} propagates and skips the rest`, async () => {
        const steps = [
            makeStep("a"),
            makeStep("b", {run() { throw new StepStop({kind, summary: "boom"}); }}),
            makeStep("c"),
        ];
        const {state, ctx} = setup(steps);
        const result = await runFlow({steps, ctx, state});
        assert.equal(result.ok, false);
        assert.equal(result.stop.kind, kind);
        assert.deepEqual(statuses(state), ["done", "failed", "skipped"]);
    });
}

test("plain errors become fail stops", async () => {
    const steps = [makeStep("a", {run() { throw new Error("x"); }})];
    const {state, ctx} = setup(steps);
    const result = await runFlow({steps, ctx, state});
    assert.equal(result.stop.kind, "fail");
});

test("onFinish runs in reverse and isolates exceptions", async () => {
    const order = [];
    const steps = [
        makeStep("a", {onFinish() { order.push("a"); return {commands: ["cmd-a"]}; }}),
        makeStep("b", {onFinish() { order.push("b"); throw new Error("finish boom"); }}),
        makeStep("c", {onFinish() { order.push("c"); return {warnings: ["w-c"]}; }}),
        makeStep("d", {skip: true, onFinish() { order.push("d"); }}),
    ];
    const {state, ctx} = setup(steps);
    const result = await runFlow({steps, ctx, state});
    assert.deepEqual(order, ["c", "b", "a"]);
    assert.deepEqual(result.finishCommands, ["cmd-a"]);
    assert.equal(result.finishWarnings.length, 2);
    assert.match(result.finishWarnings[1], /finish boom/);
    assert.ok(result.finishWarnings.includes("w-c"));
});

test("onFinish runs for the failed step too", async () => {
    let outcome = null;
    const steps = [makeStep("a", {
        run() { throw new StepStop({kind: "fail", summary: "x"}); },
        onFinish(ctx, value) { outcome = value; },
    })];
    const {state, ctx} = setup(steps);
    await runFlow({steps, ctx, state});
    assert.equal(outcome.ok, false);
    assert.equal(outcome.stop.kind, "fail");
});

test("SIGINT in a critical step finishes it, then stops with notice", async () => {
    const steps = [
        makeStep("a", {
            critical: true,
            notice: "hold on",
            async run(ctx) {
                process.emit("SIGINT");
                await new Promise(resolve => setTimeout(resolve, 10));
                assert.equal(ctx.abortController.signal.aborted, false);
            },
        }),
        makeStep("b"),
    ];
    const {state, ctx} = setup(steps);
    const seen = [];
    const renderer = {update(s) { seen.push(...s.steps[0].detailLines); }, stop() {}};
    const result = await runFlow({steps, ctx, state, renderer});
    assert.equal(result.ok, false);
    assert.equal(result.stop.kind, "abort");
    assert.equal(state.steps[0].status, "done");
    assert.equal(state.steps[1].status, "skipped");
    assert.ok(seen.includes("hold on"));
});

test("SIGINT in a non-critical step aborts the controller", async () => {
    const steps = [makeStep("a", {
        async run(ctx) {
            process.emit("SIGINT");
            assert.equal(ctx.abortController.signal.aborted, true);
            throw new Error("killed");
        },
    })];
    const {state, ctx} = setup(steps);
    const result = await runFlow({steps, ctx, state});
    assert.equal(result.stop.kind, "abort");
    assert.equal(state.steps[0].status, "failed");
});
