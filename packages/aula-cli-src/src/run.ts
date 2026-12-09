// The command line: usage, arguments and the dispatch to the commands.

import path from "node:path";

import type { Capabilities } from "@beff/diy";

import type { AulaVideo, Voice } from "@beff/aula";
import { voiceArgument, wrongArgument } from "@beff/aula-video";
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
Each command reads <folder>/index.ts and nothing else: its default export
is one video (AulaVideo) or a series (AulaSeries: its videos and
nested series, in order). Drafts are skipped unless --include-drafts.
check, web and site run on every video; preview, export and timeline
need one video: on a series, give --video <id>. tokens takes no folder,
or one video to read the texts with its lexicon.
<chapter> is a chapter name: the id of the chapter, such as
double-the-side. title is not a chapter argument. The title card is the
first scene of the video. It shows the title from AulaVideo({ title }).
A check or preview of the whole video includes the title card.
Each chapter module holds its script, storyboard notes and animations;
messages name its lines (file:line:col).

aula check <folder> [<chapter> ...] [--json] [--include-drafts] [--voice <voice>]
                                          the gate: every check, with no frames, on each
                                          video of the folder in order: only the findings,
                                          a note for each word whose reading is not clear,
                                          and the count line; skips draft: true unless
                                          --include-drafts; a series prints progress and a
                                          short summary on stderr, and checks videos at the
                                          same time up to the CPU count with a pool of
                                          long-lived check workers; --json prints each
                                          result as one JSON object
aula timeline <folder> [<chapter>[:<line>] ...] [--video <id>] [--json] [--include-drafts]
                                 [--voice <voice>]
                                          the video as text, for the agent: the metaphor
                                          and camera mode of each chapter, each paragraph,
                                          say, move and embed with its line, second and
                                          note, each finding of check under its row, the
                                          notes, the pace, and the count line of check;
                                          <chapter>:<line> prints only the paragraph of
                                          that line; --json prints it as one JSON object
aula preview <folder> <out> [<chapter>[:<line>] ...] [--video <id>] [--include-drafts]
                            [--voice <voice>]
                                          the pictures: PNG stills of each move, motion
                                          stills and contact sheets of each chapter; prints
                                          the errors that stop it or the paths of the
                                          sheets, then the count line (run timeline to see
                                          the findings)
aula export <folder> <file.mp4> [--video <id>] [--srt <file.srt>] [--include-drafts]
                                [--voice <voice>]
                                          the video to send: narrated in this run, H.264 at
                                          1280x720 and 60 fps and AAC-LC at 48 kHz, 256 kb/s,
                                          mono, with the captions as a subtitle track;
                                          --srt also writes the captions to that SRT
                                          file; needs ffmpeg; only to give a file to a
                                          person, never a check: use check, timeline,
                                          preview or web
aula web <folder> [--port N] [--host H] [--include-drafts]
                                          the web app of the videos of the folder; skips
                                          draft: true unless
                                          --include-drafts; the page narrates in the
                                          browser; --host defaults to 127.0.0.1 (use
                                          0.0.0.0 to listen on all interfaces)
aula site <folder> <out> [--base <path>] [--include-drafts] [--copy-assets]
                                          a website of the videos of the folder (same as
                                          aula web; skips draft: true unless
                                          --include-drafts): the files that index.ts imports
                                          with their packages, and the web app, as plain
                                          files in <out> for any static host; the title is
                                          the title of index.ts; --base pins the site to a
                                          base path such as /aula/ (default: it works at any
                                          path); --copy-assets puts the voice files and the
                                          music stems that the videos use in the site, so it
                                          needs no host of aula (default: the page loads them
                                          from aula's hosts)
aula tokens                           Kokoro v1.0's token ids of texts, for training
                                          data: reads JSON lines {"id"?, "text"} on
                                          stdin, writes {"id"?, "batches": [{"phonemes",
                                          "ids"}]} on stdout, one batch per model run
aula tokens <folder> [--video <id>] [--include-drafts]
                                          the same, with the lexicon of the video: the
                                          phonemes that the narrator reads, to test a
                                          reading

--voice picks the narrator of the run (default: the video's recommendedNarrator, else the
one of the nearest series above it that gives one, else aula-voice). A check with another voice than aula-voice also checks the timeline of aula-voice:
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
  "--video": { what: "the id of a video", number: false },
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
  site: ["--base", "--include-drafts", "--copy-assets"],
  preview: ["--video", "--include-drafts", "--voice"],
  export: ["--video", "--srt", "--include-drafts", "--voice"],
  timeline: ["--video", "--json", "--include-drafts", "--voice"],
  tokens: ["--video", "--include-drafts"],
};

/** True for the help command. */
export const isHelp = (command: string | undefined): boolean =>
  command === undefined || command === "help" || command === "-h" || command === "--help";

/** Shared missing-folder error: every command that takes a folder uses this path. */
function missingFolder(): never {
  throw wrongArgument("missing <folder>: the folder of an index.ts (a video or a series)");
}

/** The number of arguments after the video folder of each project command: `[min, max]`. */
const ARITY: Readonly<Record<string, readonly [number, number]>> = {
  preview: [1, Infinity],
  export: [1, 1],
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
  project: AulaVideo,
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
  const [folder, out, ...more] = args.positional;
  if (folder === undefined || out === undefined || more.length > 0)
    throw wrongArgument("aula site takes a folder and an output folder", "run `aula help` for the usage");
  const base = args.values.get("--base");
  if (typeof base === "string" && !(base.startsWith("/") && base.endsWith("/")))
    throw wrongArgument(`--base ${base} must start and end with /`, "for example --base /aula/");
  return {
    folder: path.resolve(cwd, folder),
    out: path.resolve(cwd, out),
    base: typeof base === "string" ? base : null,
    includeDrafts: args.flags.has("--include-drafts"),
    copyAssets: args.flags.has("--copy-assets"),
  };
}

/** The options of `command`. */
export const optionsOf = (command: string): readonly string[] => OPTIONS[command] ?? [];
