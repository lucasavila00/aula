// The steps of a run of a command, on the bag that its entry (bare/run.ts) makes.

import { basename, relative, resolve } from "node:path";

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
import { targetChapters } from "aula-video";
import type { NarratorCapability } from "aula-voice";
import type { Command } from "aula-engine/command";

import type {
  CheckVersionCapability,
  DrawCapability,
  EnvCapability,
  FfmpegCapability,
  HostedCapability,
  IsolatesCapability,
  NativeVoiceCapability,
  RepositoryModulesCapability,
  StdinCapability,
  StoppingCapability,
  TypeCheckCapability,
} from "./capabilities.ts";
import { chapterIsolates } from "./chapter-isolates.ts";
import { startCloud } from "./cloud.ts";
import { checkRepository, draw } from "./commands.ts";
import { runJson } from "./problems.ts";
import { argumentAt, buildOptions, repositoryOf, run } from "./run.ts";
import { host } from "./video.ts";
import { selectVideo, withRepository } from "./repository-load.ts";

/** What the commands of `runCommand` use. */
type CommandCapability =
  | AssetsCapability
  | ClockCapability
  | DrawCapability
  | EnvCapability
  | FfmpegCapability
  | FsCapability
  | HostedCapability
  | IsolatesCapability
  | LogCapability
  | NarratorCapability
  | NativeVoiceCapability
  | RepositoryModulesCapability
  | RunStorageCapability
  | SiteCapability
  | StdinCapability
  | TypeCheckCapability;

/** Runs `task` in the aula run of `capabilities`. An error that stops it goes to the log, and the
 * exit code is 1. */
export async function withErrors(
  capabilities: Capabilities<
    AssetsCapability | FsCapability | HighlightCapability | LogCapability | RunStorageCapability | TexCapability
  >,
  cwd: string,
  task: () => Promise<number>,
): Promise<number> {
  await using _aulaRun = await videoRun(capabilities);
  try {
    return await task();
  } catch (e) {
    // An error of a user module is at its line, from the working directory.
    const engine = await getEngineMemoized(capabilities);
    const text = engine.report.renderDiagnostics(diagnosticsOf(capabilities, e, host(capabilities, cwd)));
    if (text !== "") capabilities.log.err(text.trimEnd());
    return 1;
  }
}

/** Runs `start`, which runs `command`: the exit code. With `--json`, an error that stops the command is one JSON object on
 * stdout, not text. */
export async function withJson(
  capabilities: Capabilities<AssetsCapability | FsCapability | LogCapability | RunStorageCapability>,
  cwd: string,
  command: Command,
  start: () => Promise<number>,
): Promise<number> {
  if (!command.json) return await start();
  return await runJson(capabilities, cwd, basename(repositoryOf(cwd, command)), start);
}

/** Starts the voice of the language that the `aula.json` of `folder` declares
 * (`Narrators.files`). */
async function startVoice(
  capabilities: Capabilities<NarratorCapability | SiteCapability>,
  cwd: string,
  folder: string,
): Promise<void> {
  const declared = capabilities.site.repository(cwd, folder);
  if (declared._tag === "Left" || declared.right == null) return;
  await settled(capabilities.narrator.files(declared.right.language));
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

/** The steps before the command `command`, after `startCloud`. The three aula packages have one
 * version, or the command does not run (ADR 15). A command that
 * narrates starts the voice of the language of its repository at once: its load overlaps the load of
 * the videos. An error of the repository is the load's to give. */
async function prepare(
  capabilities: Capabilities<
    AssetsCapability | CheckVersionCapability | NarratorCapability | RunStorageCapability | SiteCapability
  >,
  cwd: string,
  command: Command,
): Promise<void> {
  const repository = repositoryOf(cwd, command);
  const mismatch = capabilities.checkVersion(command.name, repository);
  if (mismatch != null) throw new Problems([mismatch]);
  await getEngineMemoized(capabilities);
  if (command.narrates) void startVoice(capabilities, cwd, repository);
}

/** Runs `command`: `narrate` here, or a command of a repository with
 * the checks before it. The exit code. */
export async function startCommand(
  capabilities: Capabilities<
    | AssetsCapability
    | CheckVersionCapability
    | FsCapability
    | HttpCapability
    | LogCapability
    | NarratorCapability
    | NativeVoiceCapability
    | RunStorageCapability
    | SiteCapability
    | StoppingCapability
  >,
  cwd: string,
  command: Command,
  runHere: () => Promise<number>,
): Promise<number> {
  if (command.name === "narrate") {
    const { narrate } = await import("./cloud-narration.ts");
    await narrate(capabilities, argumentAt(command, 0), argumentAt(command, 1), command.narratorUrl);
    return 0;
  }
  // The hosted files of the command come from the aula-cloud install of its repository, when its
  // aula.json names one.
  startCloud(capabilities, cwd, repositoryOf(cwd, command));
  await prepare(capabilities, cwd, command);
  return await runHere();
}

/** Runs `command`: the exit code. `install` is the entry's. */
export async function runCommand(
  capabilities: Capabilities<CommandCapability>,
  cwd: string,
  command: Command,
): Promise<number> {
  if (command.name === "build") {
    const { runBuild } = await import("./build.ts");
    const options = buildOptions(cwd, command);
    return (await runBuild(capabilities, cwd, options)) ? 0 : 1;
  }
  if (command.name === "mix") {
    const { mix } = await import("./mix.ts");
    const place = (at: number): string => resolve(cwd, argumentAt(command, at));
    await mix(capabilities, cwd, repositoryOf(cwd, command), place(0), place(1));
    return 0;
  }
  if (command.name === "draw") {
    await draw(capabilities, cwd, repositoryOf(cwd, command), resolve(cwd, argumentAt(command, 0)));
    return 0;
  }
  if (command.name === "check") {
    const checked = await checkRepository(capabilities, cwd, {
      folder: repositoryOf(cwd, command),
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
  const { name } = command;
  if (name === "install" || name === "narrate") throw new Error(`aula ${name} is not a command of a repository`);
  const repository = repositoryOf(cwd, command);
  const found = await withRepository(
    capabilities,
    cwd,
    repository,
    {
      rules: true,
      folderLabel: relative(cwd, repository) || ".",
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
      using work = chapterIsolates(capabilities, built, only);
      const ok = await run(capabilities, cwd, name, command, video, built.host, work);
      return { _tag: "Right", right: ok };
    },
  );
  if (found._tag === "Left") throw new Problems(found.left);
  return found.right ? 0 : 1;
}
