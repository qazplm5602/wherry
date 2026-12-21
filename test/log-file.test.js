import assert from "node:assert/strict";
import {existsSync, mkdtempSync, readdirSync, utimesSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {test} from "node:test";
import {createLogFile} from "../src/lib/exec.js";

test("createLogFile prunes only wherry-named logs beyond keepCount", () => {
    const dir = mkdtempSync(join(tmpdir(), "wherry-logs-"));
    for (let index = 0; index < 4; index += 1) {
        const path = join(dir, `deploy-2026010${index + 1}-000000.log`);
        writeFileSync(path, "");
        utimesSync(path, new Date(2026, 0, index + 1), new Date(2026, 0, index + 1));
    }
    writeFileSync(join(dir, "laravel.log"), "");
    utimesSync(join(dir, "laravel.log"), new Date(2000, 0, 1), new Date(2000, 0, 1));

    const logFile = createLogFile(dir, "deploy", 2);

    assert.ok(existsSync(logFile));
    assert.ok(existsSync(join(dir, "laravel.log")));
    assert.equal(readdirSync(dir).filter(name => name.startsWith("deploy-")).length, 2);
});

test("createLogFile keeps every log when keepCount is null", () => {
    const dir = mkdtempSync(join(tmpdir(), "wherry-logs-"));
    for (let index = 1; index <= 3; index += 1) {
        writeFileSync(join(dir, `deploy-2026010${index}-000000.log`), "");
    }

    createLogFile(dir, "deploy", null);

    assert.equal(readdirSync(dir).length, 4);
});
