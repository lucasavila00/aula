#!/usr/bin/env node
// `lonim`: storyboard-first narrated lonim videos. Run it anywhere in a project (a folder
// whose package.json has an "lonim" field) as `pnpm lonim <command>`. This entry point
// builds the capabilities once and runs one command.
var __rewriteRelativeImportExtension = (this && this.__rewriteRelativeImportExtension) || function (path, preserveJsx) {
    if (typeof path === "string" && /^\.\.?\//.test(path)) {
        return path.replace(/\.(tsx)$|((?:\.d)?)((?:\.[^./]+?)?)\.([cm]?)ts$/i, function (m, tsx, d, ext, cm) {
            return tsx ? preserveJsx ? ".jsx" : ".js" : d && (!ext || !cm) ? m : (d + ext + "." + cm.toLowerCase() + "js");
        });
    }
    return path;
};
import { spawn } from "node:child_process";
import * as fs from "node:fs/promises";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { printErrors } from "@beff/client";
import { Capabilities } from "@beff/diy";
import { createNative } from "./native.js";
import { Parsers } from "./parsers.js";
const base = Capabilities.create({
    clock: { now: () => performance.now(), timeout: (seconds) => AbortSignal.timeout(Math.ceil(seconds * 1000)) },
    env: { variables: process.env, pid: process.pid, parallelism: os.availableParallelism() },
    fs,
    log: {
        out: (line) => process.stdout.write(`${line}\n`),
        write: (text) => process.stdout.write(text),
        err: (line) => process.stderr.write(`${line}\n`),
    },
    spawn,
});
// The engine module is generated: build it before anything imports it.
// In a checkout, rebuild the engine component when a crate source changed. The published
// package does not export its build script: it ships the component built.
try {
    const { ensureEngine } = await import("@beff/lonim/build");
    await ensureEngine();
}
catch (e) {
    if (!(e instanceof Error && "code" in e && e.code === "ERR_PACKAGE_PATH_NOT_EXPORTED"))
        throw e;
}
const engine = await import("@beff/lonim/text");
const { problemsText } = await import("./commands.js");
const { findProject } = await import("./recipe.js");
const { USAGE, isHelp, optionsOf, parse, run, webOptions } = await import("./run.js");
const runner = await import("./runner.js");
const { native, locks } = createNative(base);
const capabilities = Capabilities.extend(base, Capabilities.create({ engine, locks, native }));
async function main(argv) {
    const [command, ...rest] = argv;
    if (command === undefined)
        throw new Error(USAGE);
    if (isHelp(command)) {
        capabilities.log.out(USAGE);
        return 0;
    }
    const cwd = process.cwd();
    const project = await findProject(capabilities, cwd);
    process.chdir(project.root);
    const args = parse(rest, optionsOf(command));
    // The project's theme: the `theme` export of its theme module.
    let themeFile;
    try {
        themeFile = createRequire(path.join(project.root, "package.json")).resolve(project.theme);
    }
    catch (e) {
        throw new Error(`the theme module "${project.theme}" (package.json "lonim".theme) cannot be found from ${project.root}: ${e instanceof Error ? e.message : String(e)}`, { cause: e });
    }
    const parsed = Parsers.ThemeModule.safeParse(await import(__rewriteRelativeImportExtension(pathToFileURL(themeFile).href)));
    if (!parsed.success) {
        throw new Error(`the theme module "${project.theme}" must export \`theme\`, a Theme: ${printErrors(parsed.errors)}`);
    }
    const runnerProject = { root: project.root, theme: parsed.data.theme };
    // The runner of this project's scenes.
    const all = Capabilities.extend(capabilities, Capabilities.create({
        runner: {
            sectionText: (recipe, index) => runner.sectionText(capabilities, runnerProject, recipe, index),
            buildSection: (recipe, index, metaJson, options) => runner.buildSection(capabilities, runnerProject, recipe, index, metaJson, options),
        },
    }));
    if (command === "web") {
        const { serve } = await import("./web/server.js");
        const stop = new AbortController();
        for (const signal of ["SIGINT", "SIGTERM"])
            process.once(signal, () => stop.abort());
        await serve(all, { project, ...webOptions(project, cwd, args), stop: stop.signal });
        return 0;
    }
    return (await run(all, project, cwd, command, args)) ? 0 : 1;
}
try {
    process.exitCode = await main(process.argv.slice(2));
}
catch (e) {
    capabilities.log.err(problemsText(capabilities, e));
    process.exitCode = 1;
}
