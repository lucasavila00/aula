// The command line: usage, arguments and the dispatch to the commands.

import path from "node:path";

import type { Capabilities } from "@beff/diy";

import type { ProjectDefinition, Voice } from "@beff/aula";
import { voiceArgument, wrongArgument } from "@beff/aula-project";
import type {
  EnvCapability,
  FsCapability,
  MusicCapability,
  NarratorCapability,
  LogCapability,
  RenderCapability,
  SpawnCapability,
} from "./capabilities.ts";
import * as commands from "./commands.ts";

export const USAGE = `\
aula: storyboard-first narrated aula videos.

<folder> is the root: the path you pass. . means the current folder.
A project folder (index.ts / defineProject) is a list of one; a playlist
folder is its subprojects. Drafts are skipped unless --include-drafts.
check, web and site run on that list; preview, export, bundle, script and
timeline need exactly one project after filtering; tokens takes no folder.
<chapter> is a chapter id such as 01-double-the-side. title is not a
chapter argument. The title card is the first scene of the video. It shows
the project title from defineProject({ music: false, title }). A check or preview of the
whole project includes the title card.
Each chapter module holds its script, storyboard notes and animations;
messages name its lines (file:line:col).

aula check <folder> [<chapter> ...] [--json] [--include-drafts] [--voice <voice>]
                                          every check, with no narration and no frames, and
                                          a note for each word whose reading is not clear;
                                          finds the projects in the folder; skips draft:
                                          true unless --include-drafts; a playlist prints
                                          progress and a short summary on stderr, and checks
                                          projects at the same time up to the CPU count with
                                          a pool of long-lived check workers;
                                          --json prints each result as one JSON object
aula preview <folder> <out> [<chapter>[:<line>] ...] [--include-drafts] [--voice <voice>]
                                          PNG pictures for review: per chapter, stills,
                                          motion stills, contact sheets and moves.md
aula export <folder> <file.mp4> [--srt <file.srt>] [--include-drafts] [--voice <voice>]
                                          the video to send: narrated in this run, H.264 at
                                          1280x720 and 60 fps and AAC-LC at 48 kHz, 256 kb/s,
                                          mono, with the captions as a subtitle track;
                                          --srt also writes the captions to that SRT
                                          file; needs ffmpeg
aula web <folder> [--port N] [--host H] [--include-drafts]
                                          the web app for a project folder (index.ts) or a
                                          playlist folder; do not point it at a monorepo root
                                          that also holds kits; skips draft: true unless
                                          --include-drafts; the page narrates in the
                                          browser; --host defaults to 127.0.0.1 (use
                                          0.0.0.0 to listen on all interfaces)
aula bundle <folder> <file.zip> [--include-drafts]
                                          the project zip: the project folder, and the
                                          packages it imports, to share or host
aula site <folder> <out> [--title <text>] [--base <path>] [--include-drafts] [--copy-assets]
                         [--voice <voice>]
                                          a website of a project or playlist folder (same as
                                          aula web; do not point it at a monorepo root that
                                          also holds kits; skips draft: true unless
                                          --include-drafts): the folder's files with the
                                          packages they import, and the web app, as plain
                                          files in <out> for any static host; --title is the
                                          site's title (default: the folder's name); --base
                                          pins the site to a base path such as /aula/
                                          (default: it works at any path); --copy-assets
                                          puts the voice files and the music stems that the
                                          projects use in the site, so it needs no host of
                                          aula (default: the page loads them from aula's
                                          hosts); --voice is the voice of "Use
                                          recommended" in the player
aula script <folder> [<chapter> ...] [--include-drafts] [--voice <voice>]
                                          the review script: each chapter with its length,
                                          each spoken beat and what is on screen
aula timeline <folder> [<chapter> ...] [--json] [--include-drafts] [--voice <voice>]
                                          print the metaphor and camera mode of each
                                          chapter, each say and move with its line,
                                          second and note (agent view), and the pace of
                                          each chapter and of the video; --json prints
                                          only the camera and the pace, as one JSON object
aula tokens                           Kokoro v1.0's token ids of texts, for training
                                          data: reads JSON lines {"id"?, "text"} on
                                          stdin, writes {"id"?, "batches": [{"phonemes",
                                          "ids"}]} on stdout, one batch per model run

--voice picks the narrator of the run (default: the project's recommendedNarrator, else
aula-voice). A check with another voice than aula-voice also checks the timeline of aula-voice:
a page that cannot run the voice plays aula-voice.

Errors make the exit code 1. Warnings do not change it.`;

/** The parsed command line after the command. */
export interface Args {
  positional: string[];
  values: Map<string, number | string>;
  /** The options with no value that the command line has. */
  flags: Set<string>;
}

// The options that take a value, with what the value is.
const VALUED: Readonly<Record<string, { what: string; number: boolean }>> = {
  "--port": { what: "a port number", number: true },
  "--host": { what: "a host", number: false },
  "--title": { what: "a title", number: false },
  "--base": { what: "a base path", number: false },
  "--srt": { what: "an SRT file path", number: false },
  "--voice": { what: "a voice", number: false },
};

/** Parses the arguments after the command; `allowed` are its options. */
export function parse(argv: readonly string[], allowed: readonly string[]): Args {
  const args: Args = { positional: [], values: new Map(), flags: new Set() };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] ?? "";
    const what = VALUED[arg];
    if (what !== undefined && allowed.includes(arg)) {
      i += 1;
      const value = argv[i];
      if (value === undefined) throw wrongArgument(`${arg} needs ${what.what}`);
      if (!what.number) {
        args.values.set(arg, value);
        continue;
      }
      if (!/^[0-9]+$/.test(value)) throw wrongArgument(`${arg} ${value} is not a number`);
      args.values.set(arg, Number(value));
    } else if (allowed.includes(arg)) {
      args.flags.add(arg);
    } else if (arg.startsWith("--")) {
      throw wrongArgument(`unknown option ${arg}`, "run `aula help` for the options of each command");
    } else {
      args.positional.push(arg);
    }
  }
  return args;
}

const OPTIONS: Readonly<Record<string, readonly string[]>> = {
  check: ["--json", "--include-drafts", "--voice"],
  web: ["--port", "--host", "--include-drafts"],
  site: ["--title", "--base", "--include-drafts", "--copy-assets", "--voice"],
  preview: ["--include-drafts", "--voice"],
  export: ["--srt", "--include-drafts", "--voice"],
  bundle: ["--include-drafts"],
  script: ["--include-drafts", "--voice"],
  timeline: ["--json", "--include-drafts", "--voice"],
};

/** True for the help command. */
export const isHelp = (command: string | undefined): boolean =>
  command === undefined || command === "help" || command === "-h" || command === "--help";

/** Shared missing-folder error: every command that takes a folder uses this path. */
function missingFolder(): never {
  throw wrongArgument("missing <folder>: the project folder, which has index.ts");
}

/** The number of arguments after the project folder of each project command: `[min, max]`. */
const ARITY: Readonly<Record<string, readonly [number, number]>> = {
  preview: [1, Infinity],
  export: [1, 1],
  bundle: [1, 1],
  script: [0, Infinity],
  timeline: [0, Infinity],
};

/** The project folder (absolute, from `cwd`) of a project command, and the arguments after it.
 * Throws for an unknown command or a wrong number of arguments. */
export function folderArgs(cwd: string, command: string, args: Args): { folder: string; rest: string[] } {
  const arity = ARITY[command];
  if (arity === undefined) throw wrongArgument(`unknown command ${command}`, "run `aula help` for the commands");
  const [folder, ...rest] = args.positional;
  if (folder === undefined) missingFolder();
  if (rest.length < arity[0] || rest.length > arity[1])
    throw wrongArgument("wrong number of arguments", "run `aula help` for the usage");
  return { folder: path.resolve(cwd, folder), rest };
}

/** The voice of the run (`--voice <voice>`), when the command line gives one: `voice-unknown`
 * when it is not a voice. With none, the run speaks the project's `recommendedNarrator`. */
export function voiceOption(values: ReadonlyMap<string, number | string>): Voice | undefined {
  const value = values.get("--voice");
  return value === undefined ? undefined : voiceArgument(String(value));
}

/** The options of `check`: the required folder whose projects it checks (absolute), the
 * chapter ids (only when the folder gives one project), `--json`, `--include-drafts` and
 * `--voice`. */
export function checkOptions(
  cwd: string,
  args: Args,
): { root: string; only: string[]; json: boolean; includeDrafts: boolean; voice: Voice | undefined } {
  const [folder, ...only] = args.positional;
  if (folder === undefined) missingFolder();
  return {
    root: path.resolve(cwd, folder),
    only,
    json: args.flags.has("--json"),
    includeDrafts: args.flags.has("--include-drafts"),
    voice: voiceOption(args.values),
  };
}

/** Options for a CLI file path. */
export interface FileArgumentOptions {
  /** Allowed file endings. Each ending includes its dot (`.mp4`, `.zip`). */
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
      `The ${options.what} path must end with ${extensionList(options.extensions)}.`,
      `Bad path: ${file}`,
    );
  return file;
}

/** Runs project command `command` on `project`, which the CLI entry loaded, with the arguments
 * `rest` after its folder; resolves true when it found no error. `web` is cli.ts's. `cwd` is the
 * working directory of the command line: paths are relative to it. */
export async function run(
  capabilities: Capabilities<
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
  project: ProjectDefinition,
  rest: readonly string[],
  flags: ReadonlySet<string> = new Set(),
  values: ReadonlyMap<string, number | string> = new Map(),
): Promise<boolean> {
  const [first = "", ...more] = rest;
  const voice = voiceOption(values);
  switch (command) {
    case "preview":
      return commands.preview(capabilities, cwd, project, path.resolve(cwd, first), more, voice);
    case "export": {
      const file = fileArgument(cwd, first, { extensions: [".mp4"], what: "video" });
      const srt = values.get("--srt");
      const captions =
        srt === undefined ? undefined : fileArgument(cwd, String(srt), { extensions: [".srt"], what: "SRT" });
      return commands.exportVideo(capabilities, cwd, project, file, captions, voice);
    }
    case "bundle":
      return commands.bundle(capabilities, project, fileArgument(cwd, first, { extensions: [".zip"], what: "zip" }));
    case "script":
      return commands.script(capabilities, cwd, project, rest, voice);
    case "timeline":
      return commands.timeline(capabilities, cwd, project, rest, flags.has("--json"), voice);
    default:
      throw wrongArgument(`unknown command ${command}`, "run `aula help` for the commands");
  }
}

/** The options of `web`: the required folder whose projects it shows (absolute), the
 * port, the listen host (default `127.0.0.1`), and `--include-drafts`. */
export function webOptions(
  cwd: string,
  args: Args,
): { root: string; port: number; host: string; includeDrafts: boolean } {
  const [folder, ...more] = args.positional;
  if (folder === undefined) missingFolder();
  if (more.length > 0) throw wrongArgument("aula web takes one folder", "run `aula help` for the usage");
  const port = args.values.get("--port");
  const host = args.values.get("--host");
  return {
    root: path.resolve(cwd, folder),
    port: typeof port === "number" ? port : 0,
    host: typeof host === "string" ? host : "127.0.0.1",
    includeDrafts: args.flags.has("--include-drafts"),
  };
}

/** The options of `site`: the folder and the output folder (absolute), the title
 * (default: the name of the folder), the base path (null: the site works at any path),
 * `--include-drafts` and `--copy-assets`. */
export function siteOptions(
  cwd: string,
  args: Args,
): {
  folder: string;
  out: string;
  title: string;
  base: string | null;
  includeDrafts: boolean;
  copyAssets: boolean;
  voice: Voice | undefined;
} {
  const [folder, out, ...more] = args.positional;
  if (folder === undefined || out === undefined || more.length > 0)
    throw wrongArgument("aula site takes a folder and an output folder", "run `aula help` for the usage");
  const title = args.values.get("--title");
  const base = args.values.get("--base");
  if (typeof base === "string" && !(base.startsWith("/") && base.endsWith("/")))
    throw wrongArgument(`--base ${base} must start and end with /`, "for example --base /aula/");
  const root = path.resolve(cwd, folder);
  return {
    folder: root,
    out: path.resolve(cwd, out),
    title: typeof title === "string" ? title : path.basename(root),
    base: typeof base === "string" ? base : null,
    includeDrafts: args.flags.has("--include-drafts"),
    copyAssets: args.flags.has("--copy-assets"),
    voice: voiceOption(args.values),
  };
}

/** The options of `command`. */
export const optionsOf = (command: string): readonly string[] => OPTIONS[command] ?? [];
