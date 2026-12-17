import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {join} from "node:path";
import {test} from "node:test";
import {fileURLToPath} from "node:url";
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
    for (const key of ["$schema", "source", "type", "target", "git", "build", "after", "health", "backup", "ignore"]) {
        assert.ok(Object.hasOwn(schema.properties, key), `missing schema property: ${key}`);
    }
});

test("example configs validate cleanly with their .env.example files", () => {
    for (const exampleName of ["dir-deploy", "jar-deploy"]) {
        const exampleDir = join(REPO_ROOT, "examples", exampleName);
        const configPath = join(exampleDir, "wherry.config.json");
        const rawConfig = JSON.parse(readFileSync(configPath, "utf8"));
        const envConfig = parseEnv(readFileSync(join(exampleDir, ".env.example"), "utf8"));

        const normalized = validateConfig(rawConfig, envConfig, {configDir: exampleDir, configPath});
        assert.equal(normalized.type, exampleName === "dir-deploy" ? "dir" : "file");
        assert.equal(normalized.ssh.host, "deploy@example.com");
        assert.ok(normalized.target.startsWith("/"));
        assert.ok(normalized.backup.dir.startsWith("/"));
    }
});
