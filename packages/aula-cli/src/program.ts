// The steps of a run of a command, on the bag that its entry (bare/run.ts) makes.

import { basename, resolve } from "node:path";

import type { Capabilities } from "@beff/diy";

import { resolveChapters, videoRun } from "@beff/aula";
import {
  type AssetsCapability,
  type HighlightCapability,
  type Diagnostic,
  diagnosticsOf,
  type Either,
  getEngineMemoized,
  Problems,
  type RunStorageCapability,
  settled,
  type TexCapability,
} from "aula-engine";
import type { ClockCapability, HttpCapability, LogCapability } from "aula-engine/capability";
import type { FsCapability, SiteCapability } from "aula-project/program";
import { type ChecksCapability, targetChapters } from "aula-video";
import type { NarratorCapability } from "aula-voice";
import type { Command } from "aula-engine/command";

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
} from "./capabilities.ts";
import { chapterWork } from "./chapter-steps.ts";
import { keepCloud } from "./cloud.ts";
import { checkRepository } from "./commands.ts";
import { runJson } from "./problems.ts";
import { argumentAt, buildOptions, repositoryOf, run } from "./run.ts";
import { noProjectHost } from "./video.ts";
import { openProject, selectVideo, withRepository } from "./repository-load.ts";

/** What the commands of `runCommand` use. */
type CommandCapability =
  | AssetsCapability
  | ChaptersCapability
  | ChecksCapability
  | ClockCapability
  | DrawCapability
  | EnvCapability
  | FfmpegCapability
  | FsCapability
  | HostedCapability
  | LogCapability
  | NarratorCapability
  | NativeVoiceCapability
  | CommandProjectCapability
  | ProjectCapability
  | RunStorageCapability
  | SiteCapability;

/** Runs `task` in the aula run of `capabilities`. An error that stops it goes to the log, and the
 * exit code is 1. */
export async function withErrors(
  capabilities: Capabilities<
    AssetsCapability | HighlightCapability | LogCapability | RunStorageCapability | TexCapability
  >,
  task: () => Promise<number>,
): Promise<number> {
  await using _aulaRun = await videoRun(capabilities);
  try {
    return await task();
  } catch (e) {
    // An error of a user module is at its line, from the working directory.
    const engine = await getEngineMemoized(capabilities);
    const text = engine.report.renderDiagnostics(diagnosticsOf(capabilities, e, noProjectHost(capabilities)));
    if (text !== "") capabilities.log.err(text.trimEnd());
    return 1;
  }
}

/** Runs `start`, which runs `command`: the exit code. With `--json`, an error that stops the command is one JSON object on
 * stdout, not text. */
export async function withJson(
  capabilities: Capabilities<ChecksCapability | LogCapability | RunStorageCapability>,
  cwd: string,
  command: Command,
  start: () => Promise<number>,
): Promise<number> {
  if (!command.json) return await start();
  return await runJson(capabilities, basename(repositoryOf(cwd, command)), start);
}

/** What the host gives of `aula install`: the lines to print, and the errors of the steps that failed. */
export interface Installed {
  readonly lines: readonly string[];
  readonly failed: readonly Diagnostic[];
}

/** Prints each step of `aula install` that was done (or would be done, in a dry run), and throws an error
 * for each step that failed: the exit code. */
export function printInstall(capabilities: Capabilities<LogCapability>, { lines, failed }: Installed): number {
  for (const line of lines) capabilities.log.out(line);
  if (failed.length > 0) throw new Problems([...failed]);
  return 0;
}

/** Runs `narrate`, which uses no project: the exit code. */
export async function runNarrate(
  capabilities: Capabilities<
    | AssetsCapability
    | FsCapability
    | HttpCapability
    | LogCapability
    | NarratorCapability
    | NativeVoiceCapability
    | RunStorageCapability
    | StoppingCapability
  >,
  command: Command,
): Promise<number> {
  const { narrate } = await import("./cloud-narration.ts");
  await narrate(capabilities, argumentAt(command, 0), argumentAt(command, 1), command.narratorUrl);
  return 0;
}

/** Runs `command`: the exit code. `install` is the entry's. */
export async function runCommand(
  capabilities: Capabilities<CommandCapability>,
  cwd: string,
  command: Command,
): Promise<number> {
  const { name } = command;
  if (name === "install" || name === "narrate" || name === "draw")
    throw new Error(`aula ${name} does not load the videos of a project`);
  const opened = openProject(capabilities, repositoryOf(cwd, command), name);
  if (opened._tag === "Right") {
    // The hosted files of the command come from the aula-cloud install of its project, when its aula.json names one.
    keepCloud(capabilities, opened.right.cloud);
    // A command that narrates starts the voice at once: its load overlaps the load of the videos.
    if (command.narrates) void settled(capabilities.narrator.files(opened.right.language));
  }
  if (name === "build") {
    const { runBuild } = await import("./build.ts");
    return (await runBuild(capabilities, cwd, opened, buildOptions(cwd, command))) ? 0 : 1;
  }
  if (opened._tag === "Left") throw new Problems(opened.left);
  const declared = opened.right;
  if (name === "mix") {
    const { mix } = await import("./mix.ts");
    const place = (at: number): string => resolve(cwd, argumentAt(command, at));
    await mix(capabilities, cwd, declared, place(0), place(1));
    return 0;
  }
  if (name === "check") {
    const checked = await checkRepository(capabilities, cwd, declared, {
      only: command.positional,
      json: command.json,
      videoId: command.video,
      site: false,
      snapshot: false,
      prebuilt: false,
    });
    if (checked._tag === "Left") throw new Problems(checked.left);
    return checked.right.ok ? 0 : 1;
  }
  // The commands of one video: the video of the repository, or `--video <id>` of its playlist.
  const found = await withRepository(
    capabilities,
    cwd,
    declared,
    {
      rules: true,
      command: name,
      only: command.video,
      one: true,
    },
    async (built): Promise<Either<Diagnostic[], boolean>> => {
      const picked = selectVideo(built);
      // Its chapters load one time, here. A command about some chapters loads only their modules.
      // `preview` takes its out folder first.
      const targets = name === "preview" ? command.positional.slice(1) : command.positional;
      const only = name === "export" ? null : targetChapters(capabilities, picked, targets, name === "preview");
      const video = await resolveChapters(picked, only);
      using work = chapterWork(capabilities, built.ids);
      const ok = await run(capabilities, cwd, name, command, video, built.host, work);
      return { _tag: "Right", right: ok };
    },
  );
  if (found._tag === "Left") throw new Problems(found.left);
  return found.right ? 0 : 1;
}
