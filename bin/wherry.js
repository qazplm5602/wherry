#!/usr/bin/env node
// JSON import attributes work in Node 22+ and bundle cleanly under Bun --compile.
import pkg from "../package.json" with {type: "json"};
import {runCli} from "../src/cli.js";

process.exitCode = await runCli(process.argv.slice(2), {version: pkg.version});
