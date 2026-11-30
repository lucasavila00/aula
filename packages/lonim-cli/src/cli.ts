#!/usr/bin/env node
// `lonim`: storyboard-first narrated lonim videos. Run it anywhere in a workspace (a folder
// whose package.json has an "lonim" field) as `pnpm lonim <command>`. This entry point
// builds the capabilities once and runs one command.

import { spawn } from "node:child_process";
import * as fs from "node:fs/promises";
import { createRequire, registerHooks } from "node:module";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { printErrors } from "@beff/client";
import { Capabilities } from "@beff/diy";

import type {
  ClockCapability,
  EngineCapability,
  EnvCapability,
  FsCapability,
  LocksCapability,
  LogCapability,
  RenderCapability,
  RunnerCapability,
  SpawnCapability,
} from "./capabilities.ts";
import { createLocks } from "./locks.ts";
import { createRender } from "./render.ts";
import { Parsers } from "./parsers.ts";

// Each load of the entry module (`?lonim=N`, runner.ts) imports the workspace's modules that it
// reaches by relative imports fresh too, so a long-running `lonim web` sees edits. Packages
// (the kit, @beff/lonim) stay one instance.
registerHooks({
  resolve(specifier, context, next) {
    const result = next(specifier, context);
    const parent = context.parentURL;
    if (parent === undefined || !(specifier.startsWith("./") || specifier.startsWith("../"))) return result;
    const version = new URL(parent).searchParams.get("lonim");
    if (version === null || !result.url.startsWith("file:")) return result;
    const url = new URL(result.url);
    url.searchParams.set("lonim", version);
    return { ...result, url: url.href };
  },
});

const base = Capabilities.create<ClockCapability | EnvCapability | FsCapability | LogCapability | SpawnCapability>({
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
// In a checkout, rebuild the engine and renderer components when a crate source changed. The
// published packages do not export the build script: they ship the components built.
try {
  const { ensureEngine } = await import("@beff/lonim/build");
  await ensureEngine();
} catch (e) {
  if (!(e instanceof Error && "code" in e && e.code === "ERR_PACKAGE_PATH_NOT_EXPORTED")) throw e;
}
const engine = await import("@beff/lonim/text");
const { problemsText } = await import("./commands.ts");
const { findWorkspace } = await import("./project.ts");
const { USAGE, isHelp, optionsOf, parse, run, webOptions } = await import("./run.ts");
const runner = await import("./runner.ts");

const locks = createLocks(base, {
  heavy: path.join(os.homedir(), ".cache/lonim/heavy.lock"),
  projects: ".cache/lonim",
});
const render = createRender(base, process.execPath);
const capabilities = Capabilities.extend(
  base,
  Capabilities.create<EngineCapability | LocksCapability | RenderCapability>({ engine, locks, render }),
);

async function main(argv: readonly string[]): Promise<number> {
  const [command, ...rest] = argv;
  if (command === undefined) throw new Error(USAGE);
  if (isHelp(command)) {
    capabilities.log.out(USAGE);
    return 0;
  }
  const workspace = await findWorkspace(capabilities, process.cwd());
  process.chdir(workspace.root);
  const args = parse(rest, optionsOf(command));
  // The workspace's theme: the `theme` export of its theme module.
  let themeFile: string;
  try {
    themeFile = createRequire(path.join(workspace.root, "package.json")).resolve(workspace.theme);
  } catch (e) {
    throw new Error(
      `the theme module "${workspace.theme}" (package.json "lonim".theme) cannot be found from ${workspace.root}: ${e instanceof Error ? e.message : String(e)}`,
      { cause: e },
    );
  }
  const parsed = Parsers.ThemeModule.safeParse(await import(pathToFileURL(themeFile).href));
  if (!parsed.success) {
    throw new Error(
      `the theme module "${workspace.theme}" must export \`theme\`, a Theme: ${printErrors(parsed.errors)}`,
    );
  }
  const runnerWorkspace = { ...workspace, theme: parsed.data.theme };
  // The runner of this workspace's scenes.
  const all = Capabilities.extend(
    capabilities,
    Capabilities.create<RunnerCapability>({
      runner: {
        projects: () => runner.loadProjects(capabilities, runnerWorkspace),
        projectsAt: (other) => runner.loadProjects(capabilities, { ...other, theme: parsed.data.theme }),
        chapterText: (project, index) => runner.chapterText(capabilities, runnerWorkspace, project, index),
        buildChapter: (project, index, metaJson, options) =>
          runner.buildChapter(capabilities, runnerWorkspace, project, index, metaJson, options),
      },
    }),
  );
  if (command === "web") {
    const { serve } = await import("./web/server.ts");
    const stop = new AbortController();
    for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => stop.abort());
    await serve(all, { workspace, ...webOptions(args), stop: stop.signal });
    return 0;
  }
  return (await run(all, workspace, command, args)) ? 0 : 1;
}

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (e) {
  capabilities.log.err(problemsText(capabilities, e));
  process.exitCode = 1;
}
