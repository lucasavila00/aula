// What the entries of the commands share: the Node CLI (cli.ts) and the entry with no Node
// (bare/run.ts). Each entry makes the bag of the run. Here are the steps of a run on that bag.

import { basename, join, relative, sep } from "node:path";

import type { Capabilities } from "@beff/diy";

import { type LazyVideo, resolveChapters, videoRun } from "@beff/aula";
import {
  type AssetsCapability,
  type Diagnostic,
  diagnosticsOf,
  type Either,
  fault,
  getEngineMemoized,
  planned,
  Problems,
  type RunStorageCapability,
  settled,
  type StepResult,
  type TexCapability,
} from "aula-engine";
import type { ClockCapability, HttpCapability, LogCapability } from "aula-engine/capability";
import {
  type FetchLatest,
  getDeclaredRepositoryMemoized,
  oneVersion,
  refreshLatest,
  type SpawnCapability,
} from "aula-project/node";
import { targetChapters } from "aula-video";
import type { NarratorCapability } from "aula-voice";
import type { FsCapability } from "aula-voice/node";

import { argumentAt, type Args, type CommandLine, type CommandName } from "./args.ts";
import type {
  DrawCapability,
  EnvCapability,
  HostedFilesCapability,
  ListenCapability,
  RepositoryModulesCapability,
  ThreadCapability,
  WatchCapability,
} from "./capabilities.ts";
import { startCloud } from "./cloud.ts";
import { checkRepository, diffSnapshots, tokens } from "./commands.ts";
import { cliVersion, PACKAGE } from "./package.ts";
import { runJson } from "./problems.ts";
import type { RunLog } from "./run-log.ts";
import { buildOptions, checkOptions, devOptions, diffOptions, repositoryOf, run } from "./run.ts";
import { tokensFor } from "./tokens.ts";
import { host } from "./video.ts";
import { selectVideo, withRepository } from "./workspace-load.ts";

/** What the commands of `runCommand` use. */
type CommandCapability =
  | AssetsCapability
  | ClockCapability
  | DrawCapability
  | EnvCapability
  | FsCapability
  | HostedFilesCapability
  | HttpCapability
  | ListenCapability
  | LogCapability
  | NarratorCapability
  | RepositoryModulesCapability
  | RunStorageCapability
  | SpawnCapability
  | ThreadCapability
  | WatchCapability;

/** Runs `task` in the aula run of `capabilities`. An error that stops it goes to the log, and the
 * exit code is 1. */
export async function withErrors(
  capabilities: Capabilities<AssetsCapability | FsCapability | LogCapability | RunStorageCapability | TexCapability>,
  cwd: string,
  task: () => Promise<number>,
): Promise<number> {
  await using _aulaRun = await videoRun(capabilities);
  try {
    return await task();
  } catch (e) {
    // An error of a user module is at its line, from the working directory.
    const engine = await getEngineMemoized(capabilities);
    const text = engine.engine.renderDiagnostics(diagnosticsOf(capabilities, e, host(capabilities, cwd)));
    if (text !== "") capabilities.log.err(text.trimEnd());
    return 1;
  }
}

/** Prints what the command line `line` asks for, or runs its command with `start`: the exit code. */
export async function runLine(
  capabilities: Capabilities<AssetsCapability | FsCapability | LogCapability | RunStorageCapability>,
  cwd: string,
  line: CommandLine,
  start: (command: CommandName, args: Args) => Promise<number>,
): Promise<number> {
  if (line.kind === "print") {
    // With no command, the list of the commands is an error: a call with nothing to do.
    if (line.error) capabilities.log.err(line.text);
    else capabilities.log.out(line.text);
    return line.error ? 1 : 0;
  }
  if (line.kind === "version") {
    capabilities.log.out(await cliVersion(capabilities, PACKAGE));
    return 0;
  }
  const { command, args } = line;
  // With --json, an error that stops the command, from here on, is one JSON object on stdout, not
  // text. Arguments that do not parse print text: there, --json is not known.
  if (!args.flags.has("--json")) return await start(command, args);
  return await runJson(capabilities, cwd, basename(repositoryOf(cwd, args)), () => start(command, args));
}

/** Starts the voice of the language that the `aula.json` of `folder` declares
 * (`Narrators.files`): one worker of the pool loads aula-voice of that language. */
async function startVoice(
  capabilities: Capabilities<AssetsCapability | FsCapability | NarratorCapability | RunStorageCapability>,
  cwd: string,
  folder: string,
): Promise<void> {
  const declared = await settled(getDeclaredRepositoryMemoized(capabilities, cwd, folder));
  if (declared._tag === "Left" || declared.right == null) return;
  const { site } = await getEngineMemoized(capabilities);
  await settled(capabilities.narrator.files(site.defaultVoice(declared.right.language), declared.right.language));
}

/** Prints each step of `aula install` that was done (or would be done, in a dry run), and throws an error
 * for each step that failed: the exit code. */
export function printInstall(capabilities: Capabilities<LogCapability>, { lines, failed }: StepResult): number {
  for (const line of lines) capabilities.log.out(line);
  if (failed.length > 0) throw new Problems([...failed]);
  return 0;
}

/** The steps before the command `command`, after `startCloud`. The three aula packages have one
 * version (`version` is the one of this package), or the command does not run (ADR 15). A command that
 * narrates starts the voice of the language of its repository at once: its load overlaps the load of
 * the videos. An error of the repository is the load's to give. */
async function prepare(
  capabilities: Capabilities<AssetsCapability | FsCapability | NarratorCapability | RunStorageCapability>,
  cwd: string,
  command: CommandName,
  args: Args,
  version: string,
): Promise<void> {
  const repository = repositoryOf(cwd, args);
  await oneVersion(capabilities, repository, version);
  const { engine } = await getEngineMemoized(capabilities);
  if (engine.planCommand(command).narrates) void startVoice(capabilities, cwd, repository);
}

/** What an entry gives to a command, next to its bag. */
export interface CommandEntry {
  /** The path of the file that runs. */
  readonly here: string;
  readonly output: RunLog;
  /** The request of the latest version (`refreshLatest`). */
  readonly fetchLatest: FetchLatest;
  /** Runs the command after the checks: the exit code. */
  readonly run: () => Promise<number>;
}

/** Runs the command `command` with its arguments `args`: `narrate`, or a command of a repository with
 * the checks before it and the out-of-date notice. The exit code. */
export async function startCommand(
  capabilities: Capabilities<
    | AssetsCapability
    | ClockCapability
    | FsCapability
    | HttpCapability
    | LogCapability
    | NarratorCapability
    | RunStorageCapability
  >,
  cwd: string,
  command: CommandName,
  args: Args,
  { here, output, fetchLatest, run: runHere }: CommandEntry,
): Promise<number> {
  if (command === "narrate") {
    const { narrate } = await import("./cloud-narration.ts");
    await narrate(capabilities, argumentAt(args, 0), argumentAt(args, 1), args.values.get("--narrator-url"));
    return 0;
  }
  const { engine } = await getEngineMemoized(capabilities);
  const version = await cliVersion(capabilities, PACKAGE);
  // The hosted files of the command come from the aula-cloud install of its repository, when its
  // aula.json names one.
  await startCloud(capabilities, cwd, repositoryOf(cwd, args));
  // The cache file of the latest version. A source checkout of aula has no install: it has no
  // cache file, and it asks nothing.
  const install = here.indexOf(`${sep}node_modules${sep}`);
  const latest =
    install < 0 ? undefined : join(here.slice(0, install), "node_modules", ".cache", "aula", "update.json");
  // The out-of-date notice is held before the command starts: it prints last, also after an error.
  const outdated = latest == null ? undefined : engine.updateNotice(command, latest, version);
  if (outdated != null) output.notice(outdated);
  await prepare(capabilities, cwd, command, args, version);
  if (latest == null) return runHere();
  // `dev` runs until it is stopped: its notice prints before it serves.
  if (command === "dev") output.flush();
  // The request of the latest version runs next to the command, and ends when the command ends.
  const { promise: ended, resolve: end } = Promise.withResolvers<void>();
  const [code] = await Promise.all([
    runHere().finally(end),
    refreshLatest(capabilities, fetchLatest, capabilities.clock.wall(), latest, ended),
  ]);
  return code;
}

/** What a command gets from the person who runs it. */
export interface Person {
  /** The lines of stdin (`tokens`). */
  readonly lines: () => AsyncIterable<string>;
  /** Resolves when the person stops the command: SIGINT or SIGTERM (`dev`). From this call on, the
   * first signal does not end the program. */
  readonly stopped: () => Promise<void>;
}

/** Runs the command `command` with its arguments `args`: the exit code. `install` is the entry's. */
export async function runCommand(
  capabilities: Capabilities<CommandCapability>,
  cwd: string,
  command: CommandName,
  args: Args,
  { lines, stopped }: Person,
): Promise<number> {
  const engine = await getEngineMemoized(capabilities);
  if (command === "dev") {
    const { serve } = await import("./dev/server.ts");
    await serve(capabilities, { ...devOptions(cwd, args), stopped: stopped() });
    return 0;
  }
  if (command === "build") {
    const { runBuild } = await import("./build.ts");
    const options = buildOptions(cwd, args);
    return (await runBuild(capabilities, cwd, options)) ? 0 : 1;
  }
  if (command === "check") {
    const options = checkOptions(cwd, args);
    return (await checkRepository(
      capabilities,
      cwd,
      options.repository,
      options.only,
      options.json,
      options.includeDrafts,
      options.video,
      undefined,
      options.snapshot,
    ))
      ? 0
      : 1;
  }
  if (command === "diff") {
    const options = diffOptions(cwd, args);
    return (await diffSnapshots(capabilities, options.base, options.head)) ? 0 : 1;
  }
  if (command === "tokens") {
    // With --video, the texts are read with the lexicon of that video, in its language: a test of a
    // reading. With no --video, --language gives the language, with no lexicon.
    const given = args.values.get("--language");
    const videoArg = args.values.get("--video");
    const language = given == null ? undefined : String(given);
    const videoId = videoArg == null ? undefined : String(videoArg);
    const chosen = planned(capabilities, () => engine.engine.tokensLanguage(language, videoId));
    if (videoId == null) {
      const read = tokensFor(capabilities, chosen ?? fault("aula tokens needs --language"), {});
      return (await tokens(capabilities, read, lines())) ? 0 : 1;
    }
    // The lexicon and the language of the video only: no chapter loads.
    const repository = repositoryOf(cwd, args);
    const includeDrafts = args.flags.has("--include-drafts");
    const found = await withRepository(
      capabilities,
      cwd,
      repository,
      includeDrafts,
      { rules: true, folderLabel: relative(cwd, repository) || ".", command, only: videoId, one: true },
      async (built): Promise<Either<Diagnostic[], LazyVideo>> => ({
        _tag: "Right",
        right: selectVideo(built),
      }),
    );
    if (found._tag === "Left") throw new Problems(found.left);
    const video = found.right;
    const read = tokensFor(capabilities, video.language, video.theme.narration.lexicon);
    return (await tokens(capabilities, read, lines())) ? 0 : 1;
  }
  // The commands of one video: the video of the repository, or `--video <id>` of its series.
  const repository = repositoryOf(cwd, args);
  const includeDrafts = args.flags.has("--include-drafts");
  const videoArg = args.values.get("--video");
  const found = await withRepository(
    capabilities,
    cwd,
    repository,
    includeDrafts,
    {
      rules: true,
      folderLabel: relative(cwd, repository) || ".",
      command,
      only: videoArg == null ? undefined : String(videoArg),
      one: true,
    },
    async (built): Promise<Either<Diagnostic[], boolean>> => {
      const picked = selectVideo(built);
      // Its chapters load one time, here: a lazy of the scope of the run (ADR 17). A command about
      // some chapters loads only their modules.
      // `preview` takes its out folder first.
      const targets = command === "preview" ? args.positional.slice(1) : args.positional;
      const only = command === "export" ? null : targetChapters(capabilities, picked, targets, command === "preview");
      const video = await resolveChapters(picked, only);
      const ok = await run(
        capabilities,
        cwd,
        repository,
        command,
        video,
        args.positional,
        args.flags,
        args.values,
        built.host,
      );
      return { _tag: "Right", right: ok };
    },
  );
  if (found._tag === "Left") throw new Problems(found.left);
  return found.right ? 0 : 1;
}
