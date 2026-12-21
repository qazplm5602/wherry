import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {join} from "node:path";
import {test} from "node:test";
import {fileURLToPath, pathToFileURL} from "node:url";
import {parseEnv} from "node:util";
import {validateConfig} from "../src/config/validate.js";

const REPO_ROOT = fileURLToPath(new URL("..", import.meta.url));

function readJsonFile(relativePath) {
    return JSON.parse(readFileSync(join(REPO_ROOT, relativePath), "utf8"));
}

test("wherry.schema.json parses and defines every RawConfig property", () => {
    const schema = readJsonFile("schemas/wherry.schema.json");
    assert.equal(schema.type, "object");
    assert.deepEqual(schema.required, ["source"]);
    for (const key of ["$schema", "root", "source", "type", "target", "git", "build", "after", "health", "backup", "ignore", "log"]) {
        assert.ok(Object.hasOwn(schema.properties, key), `missing schema property: ${key}`);
    }
});

test("dir-deploy json example validates cleanly with its .env.example", () => {
    const exampleDir = join(REPO_ROOT, "examples", "dir-deploy");
    const configPath = join(exampleDir, "wherry.config.json");
    const rawConfig = JSON.parse(readFileSync(configPath, "utf8"));
    const envConfig = parseEnv(readFileSync(join(exampleDir, ".env.example"), "utf8"));

    const normalized = validateConfig(rawConfig, envConfig, {configDir: exampleDir, configPath});
    assert.equal(normalized.type, "dir");
    assert.equal(normalized.ssh.host, "deploy@example.com");
    assert.ok(normalized.target.startsWith("/"));
    assert.ok(normalized.backup.dir.startsWith("/"));
    assert.equal(normalized.log.dir, join(exampleDir, "logs"));
    assert.equal(normalized.log.keep, 20);
});

test("jar-deploy mjs example loads default export and validates cleanly", async () => {
    const exampleDir = join(REPO_ROOT, "examples", "jar-deploy");
    const configPath = join(exampleDir, "wherry.config.mjs");
    const importedModule = await import(pathToFileURL(configPath).href);
    const envConfig = parseEnv(readFileSync(join(exampleDir, ".env.example"), "utf8"));

    const normalized = validateConfig(importedModule.default, envConfig, {configDir: exampleDir, configPath});
    assert.equal(normalized.type, "file");
    assert.equal(normalized.ssh.host, "deploy@example.com");
    assert.ok(normalized.target.startsWith("/"));
    assert.ok(normalized.backup.dir.startsWith("/"));
    assert.equal(normalized.log.dir, null);
});
