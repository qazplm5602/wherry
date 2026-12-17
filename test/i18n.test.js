import assert from "node:assert/strict";
import {mkdtempSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {test} from "node:test";
import {loadConfig} from "../src/config/load.js";
import {createTranslator, detectLocale} from "../src/lib/i18n.js";
import {en} from "../src/locales/en.js";
import {ko} from "../src/locales/ko.js";
import {createFlowState, runFlow} from "../src/runner.js";

test("detectLocale priority", () => {
    assert.equal(detectLocale("ko", {WHERRY_LANG: "en"}), "ko");
    assert.equal(detectLocale("fr", {WHERRY_LANG: "ko"}), "en");
    assert.equal(detectLocale(undefined, {WHERRY_LANG: "ko_KR", LC_ALL: "en_US", LANG: "en_US"}), "ko");
    assert.equal(detectLocale(undefined, {LC_ALL: "ko_KR.UTF-8", LANG: "en_US"}), "ko");
    assert.equal(detectLocale(undefined, {LANG: "ko_KR.UTF-8"}), "ko");
    assert.equal(detectLocale(undefined, {LANG: "en_US.UTF-8"}), "en");
    assert.equal(detectLocale(undefined, {}), "en");
});

test("createTranslator interpolates and falls back", () => {
    assert.equal(createTranslator("en")("runner.stopAfter", {title: "Deploy"}), "Stopping after Deploy completes");
    assert.equal(createTranslator("ko")("runner.stopAfter", {title: "Deploy"}), "Deploy 완료 후 중단합니다");
    assert.equal(createTranslator("ko")("no.such.key"), "no.such.key");
    assert.equal(createTranslator("xx")("runner.interrupted"), "Interrupted");
});

test("en and ko have identical key sets", () => {
    assert.deepEqual(Object.keys(ko).sort(), Object.keys(en).sort());
});

test("loadConfig messages follow locale", async () => {
    const dir = mkdtempSync(join(tmpdir(), "wherry-i18n-"));
    await assert.rejects(loadConfig({cwd: dir, profile: "prod", locale: "en"}), error => error.summary === "No config file found");
    await assert.rejects(loadConfig({cwd: dir, profile: "prod", locale: "ko"}), error => error.summary === ko["config.noneFound"]);
    writeFileSync(join(dir, "wherry.config.json"), "{}");
    await assert.rejects(loadConfig({cwd: dir, profile: "prod", locale: "ko"}), error => error.summary === "프로필 env 파일을 찾을 수 없습니다: .env.prod");
});

test("runFlow messages follow locale", async () => {
    for (const locale of ["en", "ko"]) {
        const t = createTranslator(locale);
        const steps = [
            {id: "a", title: "Deploy", critical: true, async run() { process.emit("SIGINT"); }},
            {id: "b", title: "b", critical: false, run() {}},
        ];
        const state = createFlowState({profile: "p", command: "deploy", dryRun: false, stepTitles: ["Deploy", "b"]});
        const seen = [];
        const renderer = {update(s) { seen.push(...s.steps[0].detailLines); }, stop() {}};
        const result = await runFlow({steps, ctx: {t, abortController: new AbortController()}, state, renderer});
        assert.ok(seen.includes(t("runner.stopAfter", {title: "Deploy"})));
        assert.equal(result.stop.summary, t("runner.interrupted"));
    }
    assert.notEqual(createTranslator("en")("runner.interrupted"), createTranslator("ko")("runner.interrupted"));
});
