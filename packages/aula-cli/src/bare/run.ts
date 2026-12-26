// The commands of aula as one function (#2535): `run(command, host)` runs one command, with its output,
// its files and its exit code. It runs in a bare V8 context: scripts/build-bare.ts bundles it with no
// import of Node.
//
// It is an entry: it makes the bag of the run from what the host gives, and runs the
// same code (program.ts). `serve` is the entry of the other isolates of a run (chapter-steps.ts).

import { videoRun } from "@beff/aula";
import { Capabilities } from "@beff/diy";

import {
  type AssetsCapability,
  type ChapterStep,
  type HighlightCapability,
  memoryStorage,
  once,
  type PinnedFile,
  type RunStorage,
  type RunStorageCapability,
  type TexCapability,
  texClientOf,
} from "aula-engine";
import type { ClockCapability, HttpCapability, Log, LogCapability } from "aula-engine/capability";
import type { FsCapability, SiteCapability } from "aula-project/program";
import type { Command } from "aula-engine/command";
import type { ChecksCapability } from "aula-video";
import type { NarratorCapability, Narrators } from "aula-voice";

import { keptNarrators } from "../aula-voice.ts";
import type {
  ChaptersCapability,
  DrawCapability,
  EnvCapability,
  FfmpegCapability,
  HostedCapability,
  NativeVoiceCapability,
  CommandProjectCapability,
  ProjectCapability,
  StoppingCapability,
} from "../capabilities.ts";
import { chapterSteps, type StepAnswer } from "../chapter-steps.ts";
import { getCloud } from "../cloud.ts";
import { printInstall, runCommand, runNarrate, withErrors, withJson } from "../program.ts";
import { type ProgressReader, runLog, type RunLog } from "../run-log.ts";
import { repositoryOf } from "../run.ts";
import { hostHttp } from "./host-http.ts";
import { hostFs } from "./host-fs.ts";
import type { Host } from "./host.ts";
import { mathjax } from "./mathjax.ts";

/** The capabilities of a run on a host. */
type HostCapability =
  | AssetsCapability
  | ChaptersCapability
  | ChecksCapability
  | ClockCapability
  | DrawCapability
  | EnvCapability
  | FfmpegCapability
  | FsCapability
  | HighlightCapability
  | HostedCapability
  | HttpCapability
  | LogCapability
  | NarratorCapability
  | NativeVoiceCapability
  | CommandProjectCapability
  | ProjectCapability
  | RunStorageCapability
  | SiteCapability
  | StoppingCapability
  | TexCapability;

/** A new name for a temporary folder. */
const randomName = (): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(8)), (byte) => byte.toString(16).padStart(2, "0")).join("");

/** Who reads the progress of a command. A server runs `narrate`, `mix` and `build --for-server`
 * (docs/contracts/build-play.md). */
function readerOf({ name, forServer }: Command, terminal: boolean): ProgressReader {
  if (name === "narrate" || name === "mix" || forServer != null) return "server";
  return terminal ? "terminal" : "none";
}

/** The output of a run, for its reader. */
function outputOf({ stdout, stderr, progress }: Host, reader: ProgressReader): RunLog {
  return runLog({ stdout, stderr, progress }, reader, () => performance.now());
}

/** The bag of an isolate on `host`. */
function bagOf(host: Host, log: Log, runStorage: RunStorage): Capabilities<HostCapability> {
  const { cloud, temp, version } = host.env;
  const fs = hostFs(host.fs, randomName);
  const http = hostHttp(host);
  const getNarratorsMemoized = (): Narrators => once(capabilities, "narrators", () => keptNarrators(capabilities));

  const capabilities: Capabilities<HostCapability> = Capabilities.create<HostCapability>({
    runStorage,
    fs,
    draw: host.draw,
    log,
    assets: {
      wasm: async ({ href }) => host.wasm(href),
      hosted: async ({ sha256 }: PinnedFile) => {
        const got = await host.hosted({ sha256, cloud: getCloud(capabilities) });
        if (got._tag === "Left") return { _tag: "Left", left: got.left.message };
        return { _tag: "Right", right: await fs.readFile(got.right) };
      },
    },
    nativeVoice: host.voice,
    hosted: host.hosted,
    http,
    ffmpeg: host.ffmpeg,
    highlight: host.highlight,
    site: host.site,
    stopping: host.stopping,
    tex: () => texClientOf(capabilities, mathjax()),
    project: host.project,
    commandProject: host.project,
    clock: {
      now: () => performance.now(),
      wall: () => Date.now(),
      after: (seconds, then) => {
        const timeout = setTimeout(then, seconds * 1000);
        return { [Symbol.dispose]: () => clearTimeout(timeout) };
      },
    },
    env: { version, temp, cloud },
    narrator: {
      of: (language) => getNarratorsMemoized().of(language),
      files: (language) => getNarratorsMemoized().files(language),
    },
    chapters: host.chapters,
    checks: host.checks,
  });
  return capabilities;
}

/** Does the steps of chapters in another isolate of a run, on its `host`: the function that does one. The bag stays
 * open until the end of the isolate. */
export async function serve(host: Host): Promise<(step: ChapterStep) => Promise<StepAnswer>> {
  const capabilities = bagOf(host, outputOf(host, "none").log, memoryStorage());
  await videoRun(capabilities);
  return await chapterSteps(capabilities);
}

/** Runs `command` on `host`: the exit code. */
export async function run(command: Command, host: Host): Promise<number> {
  const { cwd } = host.env;
  using output = outputOf(host, readerOf(command, host.env.terminal));
  await using runStorage = memoryStorage();
  const capabilities = bagOf(host, output.log, runStorage);
  const start = async (): Promise<number> => {
    // `install` puts the three aula packages at one version: it runs on any versions.
    if (command.name === "install") {
      return printInstall(capabilities, host.install(repositoryOf(cwd, command), command.dryRun));
    }
    if (command.name === "narrate") return await runNarrate(capabilities, command);
    return await runCommand(capabilities, cwd, command);
  };
  return await withErrors(capabilities, () => withJson(capabilities, cwd, command, start));
}
