// The options of each command from its parsed arguments (args.ts), and the dispatch to the
// commands of one video.

import path from "node:path";

import type { Capabilities } from "@beff/diy";

import type { AulaVideo, Voice } from "@beff/aula";
import { isAulaVideo } from "@beff/aula-core";
import { attempt } from "@beff/aula-video/pool";
import { declaredRoot } from "@beff/aula-video/node";
import { error, Problems, voiceArgument, wrongArgument } from "@beff/aula-video";
import type {
  ClockCapability,
  EnvCapability,
  FsCapability,
  MusicCapability,
  NarratorCapability,
  LogCapability,
  RenderCapability,
  SpawnCapability,
} from "./capabilities.ts";
import { argumentAt, type Args, type CommandName } from "./args.ts";
import * as commands from "./commands.ts";
import { loadIndex } from "./video.ts";
import { videoFormat, type VideoFormat } from "./media.ts";

/** The project folder (absolute, from `cwd`) of a command of one video, and the arguments after
 * it. `parseArgs` (args.ts) checked their number. */
export function folderArgs(cwd: string, args: Args): { folder: string; rest: string[] } {
  return { folder: path.resolve(cwd, argumentAt(args, 0)), rest: args.positional.slice(1) };
}

/** The id of the video of `folder` when it gives one (a series, or a folder whose `index.ts`
 * does not load, gives none): the id a `not-root` suggestion selects with `--video`. */
async function videoIdOf(
  capabilities: Capabilities<FsCapability>,
  cwd: string,
  folder: string,
): Promise<string | undefined> {
  const entry = await attempt(loadIndex(capabilities, cwd, folder, []));
  return entry._tag === "Right" && isAulaVideo(entry.right) ? entry.right.id : undefined;
}

/** Refuses a folder that an `aula.json` does not declare as its root (#1427): throws
 * `not-root`, naming the declared root and the command that selects the given folder's video
 * there with `--video <id>`. The id is the command line's `--video` when given, else the id of
 * the video of `folder` when it gives one; the arguments after the folder stay in place (the
 * output of `preview`, `export` and `site` first), and every option is dropped. With no
 * `aula.json`, or when `folder` is the declared root, it returns and the command runs on the
 * folder given. A malformed `aula.json` throws `bad-aula-json` (the core lookup). */
export async function refuseNotRoot(
  capabilities: Capabilities<FsCapability>,
  cwd: string,
  command: CommandName,
  folder: string,
  args: Args,
): Promise<void> {
  const declared = await declaredRoot(capabilities, cwd, folder);
  if (declared === null || declared.folder === path.resolve(folder)) return;
  const shown = (where: string): string => path.relative(cwd, where) || ".";
  const given = args.values.get("--video");
  const id =
    given !== undefined
      ? String(given)
      : command === "web" || command === "site"
        ? undefined
        : await videoIdOf(capabilities, cwd, folder);
  const [first, ...more] = args.positional.slice(1);
  const afterOutput = command === "preview" || command === "export" || command === "site";
  const suggestion = [
    shown(declared.folder),
    ...(afterOutput && first !== undefined ? [first] : []),
    ...(id === undefined ? [] : ["--video", id]),
    ...(afterOutput ? more : args.positional.slice(1)),
  ];
  throw new Problems([
    error(
      `${shown(folder)} is not the root that ${shown(declared.file)} declares: run aula ${command} ${suggestion.join(" ")}`,
      { code: "not-root" },
    ),
  ]);
}

/** The voice of the run (`--voice <voice>`), when the command line gives one: `voice-unknown`
 * when it is not a voice. With none, the run speaks the narrator of the project's theme. */
export function voiceOption(values: ReadonlyMap<string, number | string>): Voice | undefined {
  const value = values.get("--voice");
  return value === undefined ? undefined : voiceArgument(String(value));
}

/** The options of `check`: the required folder whose projects it checks (absolute), the
 * chapter ids (only when the folder gives one project, or with `--video`), `--json`,
 * `--include-drafts` and `--video <id>` (the one video of a series that it checks).
 * `check` has no voice (#1384): it times the cues with aula-voice's durations only. */
export function checkOptions(
  cwd: string,
  args: Args,
): { root: string; only: string[]; json: boolean; includeDrafts: boolean; video: string | undefined } {
  const video = args.values.get("--video");
  return {
    root: path.resolve(cwd, argumentAt(args, 0)),
    only: args.positional.slice(1),
    json: args.flags.has("--json"),
    includeDrafts: args.flags.has("--include-drafts"),
    video: video === undefined ? undefined : String(video),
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
  if (first === undefined) throw new Error("fileArgument needs at least one file ending");
  if (second === undefined) return first;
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

/** The format of `aula export` (`--resolution` and `--fps`, as numbers by `parseArgs`, which
 * checks them against their choices in args.ts): the height × 16 / 9 wide, at the rate given.
 * Without them, the default format (720 at 60 fps). */
export function exportFormat(values: ReadonlyMap<string, number | string>): VideoFormat {
  const resolution = values.get("--resolution");
  const fps = values.get("--fps");
  return videoFormat(
    typeof resolution === "number" ? resolution : undefined,
    typeof fps === "number" ? fps : undefined,
  );
}

/** The text of `--notice`, or undefined without it: one line that is not empty. */
function noticeOption(values: ReadonlyMap<string, number | string>): string | undefined {
  const given = values.get("--notice");
  if (given === undefined) return undefined;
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
 * `rest` after its folder; resolves true when it found no error. `web` is cli.ts's. `cwd` is the
 * working directory of the command line: paths are relative to it. */
export async function run(
  capabilities: Capabilities<
    | ClockCapability
    | EnvCapability
    | FsCapability
    | MusicCapability
    | NarratorCapability
    | LogCapability
    | RenderCapability
    | SpawnCapability
  >,
  cwd: string,
  command: string,
  project: AulaVideo,
  rest: readonly string[],
  flags: ReadonlySet<string> = new Set(),
  values: ReadonlyMap<string, number | string> = new Map(),
): Promise<boolean> {
  const [first = "", ...more] = rest;
  switch (command) {
    case "preview":
      // `preview` has no voice (#1384): it times the cues with aula-voice's durations only.
      return commands.preview(capabilities, cwd, project, path.resolve(cwd, first), more, flags.has("--no-guides"));
    case "export": {
      const file = fileArgument(cwd, first, { extensions: [".mp4"], what: "video" });
      const srt = values.get("--srt");
      const captions =
        srt === undefined ? undefined : fileArgument(cwd, String(srt), { extensions: [".srt"], what: "SRT" });
      return commands.exportVideo(
        capabilities,
        cwd,
        project,
        file,
        captions,
        voiceOption(values),
        noticeOption(values),
        exportFormat(values),
      );
    }
    case "timeline":
      // `timeline` has no voice (#1384): it times the cues with aula-voice's durations only.
      return commands.timeline(capabilities, cwd, project, rest, flags.has("--json"));
    default:
      throw new Error(`aula ${command} is not a command of one video`);
  }
}

/** The options of `web`: the required folder whose projects it shows (absolute), the
 * port, the listen host (default `127.0.0.1`), and `--include-drafts`. */
export function webOptions(
  cwd: string,
  args: Args,
): { root: string; port: number; host: string; includeDrafts: boolean } {
  const port = args.values.get("--port");
  const host = args.values.get("--host");
  return {
    root: path.resolve(cwd, argumentAt(args, 0)),
    port: typeof port === "number" ? port : 0,
    host: typeof host === "string" ? host : "127.0.0.1",
    includeDrafts: args.flags.has("--include-drafts"),
  };
}

/** The options of `site`: the folder and the output folder (absolute), the base path (null: the
 * site works at any path), `--include-drafts` and `--copy-assets`. */
export function siteOptions(
  cwd: string,
  args: Args,
): {
  folder: string;
  out: string;
  base: string | null;
  includeDrafts: boolean;
  copyAssets: boolean;
} {
  const base = args.values.get("--base");
  if (typeof base === "string" && !(base.startsWith("/") && base.endsWith("/")))
    throw wrongArgument(`--base ${base} must start and end with /`, "for example --base /aula/");
  return {
    folder: path.resolve(cwd, argumentAt(args, 0)),
    out: path.resolve(cwd, argumentAt(args, 1)),
    base: typeof base === "string" ? base : null,
    includeDrafts: args.flags.has("--include-drafts"),
    copyAssets: args.flags.has("--copy-assets"),
  };
}
