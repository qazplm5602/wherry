import assert from "node:assert/strict";
import {existsSync, readFileSync} from "node:fs";
import {dirname, join, resolve} from "node:path";
import {test} from "node:test";
import {fileURLToPath} from "node:url";
import {parseEnv} from "node:util";
import schema from "../schemas/wherry.schema.json" with {type: "json"};
import {formatUsage} from "../src/cli.js";
import {validateConfig} from "../src/config/validate.js";
import {createTranslator} from "../src/lib/i18n.js";

const REPO_ROOT = fileURLToPath(new URL("..", import.meta.url));
const ENV_KEYS = ["SSH_HOST", "SSH_PORT", "SSH_KEY", "TARGET_PATH", "BACKUP_DIR", "LOG_PATH"];
const DOC_PAIRS = [
    ["README.md", "README.ko.md"],
    ["docs/cli.md", "docs/cli.ko.md"],
    ["docs/configuration.md", "docs/configuration.ko.md"],
];

function readDoc(relativePath) {
    return readFileSync(join(REPO_ROOT, relativePath), "utf8");
}

function removeCodeBlocks(markdown) {
    return markdown.replace(/^```[\s\S]*?^```/gm, "");
}

function listSchemaKeys(node, prefix = "") {
    return Object.entries(node.properties ?? {}).flatMap(([key, child]) => [
        `${prefix}${key}`,
        ...listSchemaKeys(child, `${prefix}${key}.`),
    ]);
}

function listHelpFlags() {
    const t = createTranslator("en");
    const usage = [null, "deploy", "rollback", "doctor"].map(command => formatUsage(t, command)).join("\n");
    return [...new Set(usage.match(/(?<![\w-])--?[a-z][a-z-]*/g))];
}

function readCodeBlock(markdown, language) {
    const match = new RegExp(`^\`\`\`${language}\\n([\\s\\S]*?)^\`\`\``, "m").exec(markdown);
    assert.ok(match, `missing ${language} code block`);
    return match[1];
}

test("CLI docs mention every flag in --help", () => {
    const flags = listHelpFlags();
    assert.ok(flags.includes("--dry-run") && flags.includes("-c"));
    for (const file of DOC_PAIRS[1]) {
        const doc = readDoc(file);
        const missing = flags.filter(flag => !new RegExp(`(?<![\\w-])${flag}(?![\\w-])`).test(doc));
        assert.deepEqual(missing, [], file);
    }
});

test("configuration docs mention every config and env key", () => {
    const keys = [...listSchemaKeys(schema), ...ENV_KEYS];
    for (const file of DOC_PAIRS[2]) {
        const doc = readDoc(file);
        const missing = keys.filter(key => !doc.includes(`\`${key}\``));
        assert.deepEqual(missing, [], file);
    }
});

test("English and Korean docs have the same heading levels", () => {
    for (const [english, korean] of DOC_PAIRS) {
        const [englishLevels, koreanLevels] = [english, korean].map(file =>
            removeCodeBlocks(readDoc(file)).match(/^#{1,6}(?= )/gm));
        assert.deepEqual(koreanLevels, englishLevels, korean);
    }
});

test("relative links in docs point to existing files", () => {
    for (const file of DOC_PAIRS.flat()) {
        const links = removeCodeBlocks(readDoc(file)).matchAll(/\]\(([^)\s]+)\)|(?:href|src)="([^"]+)"/g);
        for (const [, markdownLink, htmlLink] of links) {
            const path = (markdownLink ?? htmlLink).split("#")[0];
            if (path === "" || /^[a-z]+:/i.test(path)) {
                continue;
            }
            assert.ok(existsSync(resolve(REPO_ROOT, dirname(file), path)), `${file}: ${path}`);
        }
    }
});

test("README minimal config and .env example pass validation", () => {
    for (const file of DOC_PAIRS[0]) {
        const doc = readDoc(file);
        const rawConfig = JSON.parse(readCodeBlock(doc, "json"));
        const envConfig = parseEnv(readCodeBlock(doc, "ini"));
        const normalized = validateConfig(rawConfig, envConfig, {configDir: REPO_ROOT, configPath: file});
        assert.equal(normalized.target, envConfig.TARGET_PATH);
    }
});
