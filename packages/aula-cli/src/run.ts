// The options of each command from its parsed arguments (args.ts), and the dispatch to the
// commands of one video.

import type { ClockCapability, LogCapability } from "aula-engine/capability";
import path from "node:path";

import type { Capabilities } from "@beff/diy";

import type { ResolvedVideo } from "@beff/aula";
import {
  type CaptionsMode,
  type VideoFormat,
  type AssetsCapability,
  getEngine,
  type Host,
  type RunStorageCapability,
} from "aula-engine";
import type { SpawnCapability } from "aula-project/node";
import type { EnvCapability, ThreadCapability } from "./capabilities.ts";
import type { NarratorCapability } from "aula-voice";
import type { FsCapability } from "aula-voice/node";
import { argumentAt, type Args } from "./args.ts";
import * as commands from "./commands.ts";

/** The repository of a command (absolute): the current folder `cwd`, or the folder of `--repository`. */
export function repositoryOf(cwd: string, args: Args): string {
  const given = args.values.get("--repository");
  return path.resolve(cwd, given == null ? "." : String(given));
}

/** The voice of the run (`--voice <voice>`), when the command line gives one. The engine checks
 * it (`run-voice`). With none, the run uses the voice that the project's theme recommends;
 * `aula check` checks that recommendation, not this option. */
export function voiceOption(values: ReadonlyMap<string, number | string>): string | undefined | null {
  const value = values.get("--voice");
  return value == null ? undefined : String(value);
}

/** The options of `check`: the repository (absolute), the chapter numbers (only when the repository gives one
 * video, or with `--video`), `--json`,
 * `--include-drafts`, `--video <id>` (the one video of a series that it checks) and `--snapshot <file>`.
 * `check` has no voice (#1384): it times the cues with aula-voice's durations only. */
export function checkOptions(
  cwd: string,
  args: Args,
): {
  repository: string;
  only: string[];
  json: boolean;
  includeDrafts: boolean;
  video: string | undefined | null;
  snapshot: string | undefined | null;
} {
  const video = args.values.get("--video");
  const snapshot = args.values.get("--snapshot");
  return {
    repository: repositoryOf(cwd, args),
    only: args.positional,
    json: args.flags.has("--json"),
    includeDrafts: args.flags.has("--include-drafts"),
    video: video == null ? undefined : String(video),
    snapshot: snapshot == null ? undefined : path.resolve(cwd, String(snapshot)),
  };
}

/** The options of `diff`: the base snapshot (none when only the head is given) and the head
 * snapshot, both absolute from `cwd`. `parseArgs` checks that the head is there. */
export function diffOptions(cwd: string, args: Args): { base: string | undefined | null; head: string } {
  const [first = "", second] = args.positional;
  return second == null
    ? { base: undefined, head: path.resolve(cwd, first) }
    : { base: path.resolve(cwd, first), head: path.resolve(cwd, second) };
}

/** The format of `aula export` (the engine's `exportFormat`) of `--resolution` and `--fps`, as
 * numbers by `parseArgs`, which checks them against their choices in args.ts. */
export function exportFormat(
  capabilities: Capabilities<RunStorageCapability>,
  values: ReadonlyMap<string, number | string>,
): VideoFormat {
  const resolution = values.get("--resolution");
  const fps = values.get("--fps");
  return getEngine(capabilities).engine.exportFormat(
    typeof resolution === "number" ? resolution : undefined,
    typeof fps === "number" ? fps : undefined,
  );
}

/** Runs project command `command` on `project`, which the CLI entry loaded, with the arguments
 * `rest`; resolves true when it found no error. `web` is cli.ts's. `cwd` is the
 * working directory of the command line: paths are relative to it. `folder` is the repository. */
export async function run(
  capabilities: Capabilities<
    | AssetsCapability
    | ClockCapability
    | EnvCapability
    | FsCapability
    | RunStorageCapability
    | LogCapability
    | NarratorCapability
    | SpawnCapability
    | ThreadCapability
  >,
  cwd: string,
  folder: string,
  command: string,
  project: ResolvedVideo,
  rest: readonly string[],
  flags: ReadonlySet<string>,
  values: ReadonlyMap<string, number | string>,
  files?: Host | null | undefined,
): Promise<boolean> {
  const [first = "", ...more] = rest;
  switch (command) {
    case "preview":
      // `preview` has no voice (#1384): it times the cues with aula-voice's durations only.
      return commands.preview(
        capabilities,
        cwd,
        folder,
        project,
        path.resolve(cwd, first),
        more,
        flags.has("--no-guides"),
        files,
      );
    case "export": {
      const format = exportFormat(capabilities, values);
      const captions = values.get("--captions");
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- parseArgs checks --captions against the choices in args.ts
      const mode = captions == null ? undefined : (captions as CaptionsMode);
      return commands.exportVideo(capabilities, cwd, folder, project, first, format, mode, files, voiceOption(values));
    }
    case "timeline":
      // `timeline` has no voice (#1384): it times the cues with aula-voice's durations only.
      return commands.timeline(capabilities, cwd, folder, project, rest, flags.has("--json"), files);
    default:
      throw new Error(`aula ${command} is not a command of one video`);
  }
}

/** The options of `cloud-build`: whether `--contracts` was given, the contract number, the
 * narration service URL, the base folder (absolute; none when absent) and the output folder
 * (absolute; none when absent). `parseArgs` checks that a value is a number and a contract number
 * that this aula writes. */
export function cloudBuildOptions(
  cwd: string,
  args: Args,
): {
  contracts: boolean;
  contract: number | null | undefined;
  narration: string | null | undefined;
  base: string | null | undefined;
  out: string | null | undefined;
} {
  const contract = args.values.get("--contract");
  const narration = args.values.get("--narration");
  const base = args.values.get("--base");
  const out = args.values.get("--out");
  return {
    contracts: args.flags.has("--contracts"),
    contract: typeof contract === "number" ? contract : undefined,
    narration: typeof narration === "string" ? narration : undefined,
    base: typeof base === "string" ? path.resolve(cwd, base) : undefined,
    out: typeof out === "string" ? path.resolve(cwd, out) : undefined,
  };
}

/** The options of `web`: the repository (absolute), the port, the listen host (none: the engine's
 * default), and `--include-drafts`. */
export function webOptions(
  cwd: string,
  args: Args,
): { repository: string; port: number; host: string | null | undefined; includeDrafts: boolean } {
  const port = args.values.get("--port");
  const host = args.values.get("--host");
  return {
    repository: repositoryOf(cwd, args),
    port: typeof port === "number" ? port : 0,
    host: typeof host === "string" ? host : undefined,
    includeDrafts: args.flags.has("--include-drafts"),
  };
}

/** The options of `site`: the repository and the output folder (absolute), the base path (null: the
 * site works at any path), `--include-drafts` and `--copy-assets`. */
export function siteOptions(
  cwd: string,
  args: Args,
): {
  folder: string;
  out: string;
  base: string | null | undefined;
  includeDrafts: boolean;
  copyAssets: boolean;
} {
  const base = args.values.get("--base");
  return {
    folder: repositoryOf(cwd, args),
    out: path.resolve(cwd, argumentAt(args, 0)),
    base: typeof base === "string" ? base : null,
    includeDrafts: args.flags.has("--include-drafts"),
    copyAssets: args.flags.has("--copy-assets"),
  };
}
