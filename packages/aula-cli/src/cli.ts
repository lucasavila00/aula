#!/usr/bin/env node
// `aula`: storyboard-first narrated aula videos. Run it anywhere in a workspace (a folder
// whose package.json has an "aula" field) as `pnpm aula <command>`. This entry point
// builds the capabilities once and runs one command.

import { spawn } from "node:child_process";
import { existsSync, watch } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { Capabilities } from "@beff/diy";

import type {
  ClockCapability,
  EngineCapability,
  EnvCapability,
  FsCapability,
  KokoroCapability,
  LocksCapability,
  LogCapability,
  RenderCapability,
  RunnerCapability,
  SpawnCapability,
  WatchCapability,
} from "./capabilities.ts";
import { userCache } from "./cache.ts";
import { createKokoro } from "./kokoro.ts";
import { createLocks } from "./locks.ts";
import { createRender } from "./render.ts";

// A closed output pipe (`aula preview … | head -1`) does not stop the work: the command
// finishes and writes its files. Its later output goes nowhere.
process.stdout.on("error", (e: NodeJS.ErrnoException) => {
  if (e.code !== "EPIPE") throw e;
});

const base = Capabilities.create<ClockCapability | EnvCapability | FsCapability | LogCapability | SpawnCapability>({
  clock: { now: () => performance.now(), timeout: (seconds) => AbortSignal.timeout(Math.ceil(seconds * 1000)) },
  env: { variables: process.env, pid: process.pid, parallelism: os.availableParallelism() },
  fs: { ...fs, existsSync },
  log: {
    out: (line) => process.stdout.write(`${line}\n`),
    write: (text) => process.stdout.write(text),
    err: (line) => process.stderr.write(`${line}\n`),
  },
  spawn,
});

const engine = await import("@beff/aula/text");
const { problemsText } = await import("./commands.ts");
const { findWorkspace } = await import("./project.ts");
const { diagnosticsOf, withSources } = await import("./problems.ts");
const { USAGE, isHelp, optionsOf, parse, run, webOptions } = await import("./run.ts");
const runner = await import("./runner.ts");

const locks = createLocks(base, {
  heavy: path.join(os.homedir(), ".cache/aula/heavy.lock"),
  projects: ".cache/aula",
});
const render = createRender(base, process.execPath);
// aula's user cache folder: the workspaces' work files, and Kokoro's model files. MLX on Apple
// Silicon.
const cacheRoot = userCache(process.platform, os.homedir(), process.env);
const kokoro = createKokoro(
  base,
  fetch,
  path.join(cacheRoot, "models"),
  process.platform === "darwin" && process.arch === "arm64",
);
const capabilities = Capabilities.extend(
  base,
  Capabilities.create<EngineCapability | KokoroCapability | LocksCapability | RenderCapability>({
    engine,
    kokoro,
    locks,
    render,
  }),
);

/** The workspace root, once it is found: the CLI entry names files from it. */
let root = process.cwd();

async function main(argv: readonly string[]): Promise<number> {
  const [command, ...rest] = argv;
  if (command === undefined) throw new Error(USAGE);
  if (isHelp(command)) {
    capabilities.log.out(USAGE);
    return 0;
  }
  const cwd = process.cwd();
  const workspace = await findWorkspace(capabilities, cwd, cacheRoot);
  root = workspace.root;
  process.chdir(workspace.root);
  const args = parse(rest, optionsOf(command));
  if (command === "web") {
    const { serve } = await import("./web/server.ts");
    const stop = new AbortController();
    for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => stop.abort());
    // The server watches the folders of the files that the page reads.
    const web = Capabilities.create<WatchCapability>({
      watch: (folder, changed) => {
        // A folder that is not there is not watched.
        if (!existsSync(folder)) return { close: () => undefined };
        const watcher = watch(folder, (_event, name) => {
          changed(name === null ? null : path.join(folder, name));
        });
        // The folder went away: any of its modules may have changed.
        watcher.on("error", () => changed(null));
        return watcher;
      },
    });
    await serve(Capabilities.extend(capabilities, web), { workspace, ...webOptions(args), stop: stop.signal });
    return 0;
  }
  // The runner of this workspace's chapters, in this process.
  const all = Capabilities.extend(
    capabilities,
    Capabilities.create<RunnerCapability>({
      runner: runner.inProcess(capabilities, await runner.runnerWorkspace(workspace)),
    }),
  );
  return (await run(all, workspace, cwd, command, args)) ? 0 : 1;
}

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (e) {
  // An error of a workspace module is at its line, from the workspace root.
  const diagnostics = await withSources(capabilities, root, diagnosticsOf(e, runner.host(root)));
  capabilities.log.err(problemsText(capabilities, diagnostics));
  process.exitCode = 1;
}
