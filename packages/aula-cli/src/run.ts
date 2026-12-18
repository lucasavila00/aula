// The options of each command from its parsed arguments (args.ts), and the dispatch to the
// commands of one video.

import type { ClockCapability, LogCapability } from "aula-engine/capability";
import path from "node:path";

import type { Capabilities } from "@beff/diy";

import type { ResolvedVideo } from "@beff/aula";
import {
  wrongArgument,
  type CaptionsMode,
  type EngineClient,
  type TexCapability,
  type VideoFormat,
  type AssetsCapability,
  type Host,
  type RunStorageCapability,
  getEngineMemoized,
} from "aula-engine";
import type { SpawnCapability } from "aula-project/node";
import type { EnvCapability, ThreadCapability } from "./capabilities.ts";
import type { NarratorCapability } from "aula-voice";
import type { FsCapability } from "aula-voice/node";
import { argumentAt, type Args } from "./args.ts";
import * as commands from "./commands.ts";

/** The root of a command (absolute): the current folder `cwd`, or the folder of `--root`. */
export function rootOf(cwd: string, args: Args): string {
  const given = args.values.get("--root");
  return path.resolve(cwd, given == null ? "." : String(given));
}

/** The voice of the run (`--voice <voice>`), when the command line gives one. The engine checks
 * it (`run-voice`). With none, the run speaks the narrator of the project's theme. */
export function voiceOption(values: ReadonlyMap<string, number | string>): string | undefined | null {
  const value = values.get("--voice");
  return value == null ? undefined : String(value);
}

/** The options of `check`: the root (absolute), the chapter numbers (only when the root gives one
 * video, or with `--video`), `--json`,
 * `--include-drafts` and `--video <id>` (the one video of a series that it checks).
 * `check` has no voice (#1384): it times the cues with aula-voice's durations only. */
export function checkOptions(
  cwd: string,
  args: Args,
): { root: string; only: string[]; json: boolean; includeDrafts: boolean; video: string | undefined | null } {
  const video = args.values.get("--video");
  return {
    root: rootOf(cwd, args),
    only: args.positional,
    json: args.flags.has("--json"),
    includeDrafts: args.flags.has("--include-drafts"),
    video: video == null ? undefined : String(video),
  };
}

/** Options for a CLI file path. */
export interface FileArgumentOptions {
  /** Allowed file endings. Each ending includes its dot (`.mp4`, `.srt`). */
  extensions: readonly string[];
  /** The kind of file in the error text (`video`, `zip`). */
  what: string;
}

/** Writes the allowed endings for an error message (`.mp4`, `.mp4 or .webm`, `.a, .b or .c`). */
function extensionList(extensions: readonly string[]): string {
  const [first, second, ...rest] = extensions;
  if (first == null) throw new Error("fileArgument needs at least one file ending");
  if (second == null) return first;
  if (rest.length === 0) return `${first} or ${second}`;
  return `${[first, second, ...rest.slice(0, -1)].join(", ")} or ${rest[rest.length - 1] ?? ""}`;
}

/** Parses one CLI file path. It resolves the path from `cwd`. The path must end with one of
 * `extensions`. This function is the single place for file-path and file-ending rules. Every
 * command that takes a file uses it, so each command shows the same clean `wrongArgument` error.
 * Folder and chapter arguments stay in other code. */
export function fileArgument(cwd: string, value: string, options: FileArgumentOptions): string {
  const file = path.resolve(cwd, value);
  if (!options.extensions.some((extension) => file.endsWith(extension)))
    throw wrongArgument(
      `the ${options.what} path must end with ${extensionList(options.extensions)}`,
      `the path is ${file}`,
    );
  return file;
}

/** The format of `aula export` (the engine's `exportFormat`) of `--resolution` and `--fps`, as
 * numbers by `parseArgs`, which checks them against their choices in args.ts. */
export function exportFormat(engine: EngineClient, values: ReadonlyMap<string, number | string>): VideoFormat {
  const resolution = values.get("--resolution");
  const fps = values.get("--fps");
  return engine.engine.exportFormat(
    typeof resolution === "number" ? resolution : undefined,
    typeof fps === "number" ? fps : undefined,
  );
}

/** The value of `--captions` (`parseArgs` checks it against its choices): `picture` without it. */
function captionsMode(values: ReadonlyMap<string, number | string>): CaptionsMode {
  const given = values.get("--captions");
  return given === "track" || given === "srt" || given === "off" ? given : "picture";
}

/** The text of `--notice`, or undefined without it: one line that is not empty. */
export function noticeOption(values: ReadonlyMap<string, number | string>): string | undefined | null {
  const given = values.get("--notice");
  if (given == null) return undefined;
  const text = String(given);
  if (text.trim() === "" || /[\r\n]/.test(text)) {
    throw wrongArgument(
      "aula export: --notice needs one line of text that is not empty",
      "only notice: false in the theme of the video removes its notice",
    );
  }
  return text;
}

/** Runs project command `command` on `project`, which the CLI entry loaded, with the arguments
 * `rest`; resolves true when it found no error. `web` is cli.ts's. `cwd` is the
 * working directory of the command line: paths are relative to it. `folder` is the root. */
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
    | TexCapability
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
      const file = fileArgument(cwd, first, { extensions: [".mp4"], what: "video" });
      const format = exportFormat(await getEngineMemoized(capabilities), values);
      return commands.exportVideo(capabilities, cwd, folder, project, file, format, captionsMode(values), files);
    }
    case "timeline":
      // `timeline` has no voice (#1384): it times the cues with aula-voice's durations only.
      return commands.timeline(capabilities, cwd, folder, project, rest, flags.has("--json"), files);
    default:
      throw new Error(`aula ${command} is not a command of one video`);
  }
}

/** The options of `web`: the root (absolute), the
 * port, the listen host (default `127.0.0.1`), and `--include-drafts`. */
export function webOptions(
  cwd: string,
  args: Args,
): { root: string; port: number; host: string; includeDrafts: boolean } {
  const port = args.values.get("--port");
  const host = args.values.get("--host");
  return {
    root: rootOf(cwd, args),
    port: typeof port === "number" ? port : 0,
    host: typeof host === "string" ? host : "127.0.0.1",
    includeDrafts: args.flags.has("--include-drafts"),
  };
}

/** The options of `site`: the root and the output folder (absolute), the base path (null: the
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
  if (typeof base === "string" && !(base.startsWith("/") && base.endsWith("/")))
    throw wrongArgument(`--base ${base} must start and end with /`, "for example --base /aula/");
  return {
    folder: rootOf(cwd, args),
    out: path.resolve(cwd, argumentAt(args, 0)),
    base: typeof base === "string" ? base : null,
    includeDrafts: args.flags.has("--include-drafts"),
    copyAssets: args.flags.has("--copy-assets"),
  };
}
