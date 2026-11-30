#!/usr/bin/env node
// `lonim`: storyboard-first narrated lonim videos. Run it anywhere in a workspace (a folder
// whose package.json has an "lonim" field) as `pnpm lonim <command>`. This entry point
// builds the capabilities once and runs one command.

import { fork, spawn } from "node:child_process";
import { watch } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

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
  ScenesCapability,
  SpawnCapability,
  WatchCapability,
} from "./capabilities.ts";
import { createLocks } from "./locks.ts";
import { createRender } from "./render.ts";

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
  if (command === "web") {
    const { serve } = await import("./web/server.ts");
    const stop = new AbortController();
    for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => stop.abort());
    // The scenes run in scene processes (web/child.ts), which start again after a change.
    const child = fileURLToPath(new URL(`./web/child${path.extname(import.meta.url)}`, import.meta.url));
    const web = Capabilities.create<ScenesCapability | WatchCapability>({
      scenes: () => {
        const scene = fork(child, [], { cwd: workspace.root, serialization: "advanced" });
        return {
          send: (request) => scene.send(request),
          onMessage: (listener) => scene.on("message", listener),
          onExit: (listener) => scene.once("exit", listener),
          kill: () => scene.kill(),
        };
      },
      watch: (folder, changed) => {
        try {
          const watcher = watch(folder, (_event, name) => {
            changed(name === null ? null : path.join(folder, name));
          });
          // The folder went away: any of its modules may have changed.
          watcher.on("error", () => changed(null));
          return watcher;
        } catch {
          return { close: () => undefined };
        }
      },
    });
    await serve(Capabilities.extend(capabilities, web), { workspace, ...webOptions(args), stop: stop.signal });
    return 0;
  }
  // The runner of this workspace's scenes, in this process.
  const all = Capabilities.extend(
    capabilities,
    Capabilities.create<RunnerCapability>({
      runner: runner.inProcess(capabilities, await runner.runnerWorkspace(workspace)),
    }),
  );
  return (await run(all, workspace, command, args)) ? 0 : 1;
}

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (e) {
  capabilities.log.err(problemsText(capabilities, e));
  process.exitCode = 1;
}
