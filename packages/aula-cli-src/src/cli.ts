#!/usr/bin/env node
// `aula`: storyboard-first narrated aula videos. Most commands take the path of a project folder
// (the folder with `index.ts`). `check`, `web` and `site` also take a playlist folder. This entry
// point builds the capabilities once and runs one command.

import { spawn } from "node:child_process";
import { existsSync, readFileSync, statSync, watch } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import { createInterface } from "node:readline";
import path from "node:path";

import { Capabilities } from "@beff/diy";

import type {
  ClockCapability,
  EnvCapability,
  FsCapability,
  LocksCapability,
  LogCapability,
  NarratorCapability,
  RenderCapability,
  SpawnCapability,
  WatchCapability,
  WeightsCapability,
} from "./capabilities.ts";
import { createLocks } from "./locks.ts";
import { createRender } from "./render.ts";
import { aulaVoiceWeights, createAulaVoice } from "./aula-voice.ts";
import { createTokens } from "./tokens.ts";

// A closed output pipe (`aula preview … | head -1`) does not stop the work: the command
// finishes and writes its files. Its later output goes nowhere.
process.stdout.on("error", (e: NodeJS.ErrnoException) => {
  if (e.code !== "EPIPE") throw e;
});

const base = Capabilities.create<ClockCapability | EnvCapability | FsCapability | LogCapability | SpawnCapability>({
  clock: { now: () => performance.now(), timeout: (seconds) => AbortSignal.timeout(Math.ceil(seconds * 1000)) },
  env: { variables: process.env, temp: os.tmpdir(), parallelism: os.availableParallelism() },
  fs: { ...fs, existsSync, statSync, readFileSync },
  log: {
    out: (line) => process.stdout.write(`${line}\n`),
    write: (text) => process.stdout.write(text),
    err: (line) => process.stderr.write(`${line}\n`),
  },
  spawn,
});

const { diagnosticsOf, printDiagnostics } = await import("./problems.ts");
const { host, loadProject } = await import("./project.ts");
const { USAGE, checkOptions, folderArgs, isHelp, optionsOf, parse, run, siteOptions, webOptions } =
  await import("./run.ts");

const locks = createLocks(base, path.join(os.homedir(), ".cache/aula/heavy.lock"));
const render = createRender(base, process.execPath);
// The narrator: aula-voice on WebAssembly. Its weight file is in ~/.cache/aula/models, and it
// loads on its first text.
const models = path.join(os.homedir(), ".cache/aula/models");
const narrator = createAulaVoice(base, fetch, models);
const capabilities = Capabilities.extend(
  base,
  Capabilities.create<LocksCapability | NarratorCapability | RenderCapability>({
    locks,
    narrator,
    render,
  }),
);

/** The working directory: the CLI names files from it. */
const cwd = process.cwd();

async function main(argv: readonly string[]): Promise<number> {
  const [command, ...rest] = argv;
  if (command === undefined) throw new Error(USAGE);
  if (isHelp(command)) {
    capabilities.log.out(USAGE);
    return 0;
  }
  const args = parse(rest, optionsOf(command));
  if (command === "web") {
    const options = webOptions(cwd, args);
    const { serve } = await import("./web/server.ts");
    const stop = new AbortController();
    for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => stop.abort());
    // The server watches the folders of the files that the page reads, and serves aula-voice's
    // weight file from the model cache.
    const web = Capabilities.create<WatchCapability | WeightsCapability>({
      weights: aulaVoiceWeights(base, fetch, models),
      watch: (folder, changed) => {
        // A folder that is not there is not watched.
        if (!existsSync(folder)) return { close: () => undefined };
        const watcher = watch(folder, () => changed());
        // The folder went away: any of its modules may have changed.
        watcher.on("error", () => changed());
        return watcher;
      },
    });
    await serve(Capabilities.extend(capabilities, web), { ...options, stop: stop.signal });
    return 0;
  }
  if (command === "site") {
    const { site } = await import("./site.ts");
    const weights = Capabilities.create<WeightsCapability>({ weights: aulaVoiceWeights(base, fetch, models) });
    return (await site(Capabilities.extend(capabilities, weights), siteOptions(cwd, args))) ? 0 : 1;
  }
  if (command === "check") {
    const { checkRoot } = await import("./commands.ts");
    const options = checkOptions(cwd, args);
    return (await checkRoot(capabilities, cwd, options.root, options.only, options.json, options.includeDrafts))
      ? 0
      : 1;
  }
  if (command === "tokens") {
    const { tokens, tokensArgs } = await import("./commands.ts");
    tokensArgs(args.positional);
    const tokensOf = createTokens();
    return (await tokens(capabilities, tokensOf, createInterface({ input: process.stdin, crlfDelay: Infinity })))
      ? 0
      : 1;
  }
  // The project, loaded one time: its chapters run in this process, on the one engine instance.
  const { folder, rest: after } = folderArgs(cwd, command, args);
  const only = command === "preview" ? after.slice(1) : command === "timeline" || command === "script" ? after : [];
  const project = await loadProject(capabilities, cwd, folder, only);
  return (await run(capabilities, cwd, command, project, after, args.flags)) ? 0 : 1;
}

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (e) {
  // An error of a user module is at its line, from the working directory.
  await printDiagnostics(capabilities, cwd, diagnosticsOf(e, host(capabilities, cwd)), (text) =>
    capabilities.log.err(text.trimEnd()),
  );
  process.exitCode = 1;
}
