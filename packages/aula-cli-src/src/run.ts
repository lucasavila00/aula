// The command line: usage, arguments and the dispatch to the commands.

import path from "node:path";

import type { Capabilities } from "@beff/diy";

import type { ProjectDefinition } from "@beff/aula";
import { wrongArgument } from "@beff/aula-project";
import type {
  EnvCapability,
  FsCapability,
  NarratorCapability,
  LocksCapability,
  LogCapability,
  RenderCapability,
  SpawnCapability,
} from "./capabilities.ts";
import * as commands from "./commands.ts";

export const USAGE = `\
aula: storyboard-first narrated aula videos.

<folder> is a project folder: it has index.ts, which exports
defineProject({ title, theme, chapters }). <chapter> is a chapter name such as
01-double-the-side (its number and the slug of its heading), or title (the
title card). Each chapter module holds its script, storyboard notes and
animations; messages name its lines (file:line:col).

aula check <folder> [<chapter> ...] [--json]
                                          every check, with no narration and no frames, and
                                          a note for each word whose reading is not clear;
                                          --json prints the result as one JSON object
aula preview <folder> <out> [<chapter>[:<line>] ...]
                                          PNG pictures for review: per chapter, stills,
                                          motion stills, contact sheets and moves.md
aula export <folder> <file.mp4>      the video to send: narrated in this run, H.264 and
                                          AAC at 1280x720 and 30 fps; needs ffmpeg
aula web [<folder>] [--port N]        the web app for the folder if it has index.ts, else
                                          for each subfolder with index.ts, in the order of
                                          the folder names (default: the current folder);
                                          the page narrates in the browser
aula bundle <folder> <file.zip>       the project zip: the project folder, and the
                                          packages it imports, to share or host
aula script <folder>                  print the narration text with lines
aula timeline <folder> [<chapter> ...]
                                          print each say and move with its line, second
                                          and note
aula tokens                           Kokoro v1.0's token ids of texts, for training
                                          data: reads JSON lines {"id"?, "text"} on
                                          stdin, writes {"id"?, "batches": [{"phonemes",
                                          "ids"}]} on stdout, one batch per model run

Errors make the exit code 1. Warnings do not change it.`;

/** The parsed command line after the command. */
export interface Args {
  positional: string[];
  values: Map<string, number>;
  /** The options with no value that the command line has. */
  flags: Set<string>;
}

// The options that take a value, with what the value is.
const VALUED: Readonly<Record<string, string>> = {
  "--port": "a port number",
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
      if (value === undefined) throw wrongArgument(`${arg} needs ${what}`);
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
  check: ["--json"],
  web: ["--port"],
};

/** True for the help command. */
export const isHelp = (command: string | undefined): boolean =>
  command === undefined || command === "help" || command === "-h" || command === "--help";

/** The number of arguments after the project folder of each project command: `[min, max]`. */
const ARITY: Readonly<Record<string, readonly [number, number]>> = {
  check: [0, Infinity],
  preview: [1, Infinity],
  export: [1, 1],
  bundle: [1, 1],
  script: [0, 0],
  timeline: [0, Infinity],
};

/** The project folder (absolute, from `cwd`) of a project command, and the arguments after it.
 * Throws for an unknown command or a wrong number of arguments. */
export function folderArgs(cwd: string, command: string, args: Args): { folder: string; rest: string[] } {
  const arity = ARITY[command];
  if (arity === undefined) throw wrongArgument(`unknown command ${command}`, "run `aula help` for the commands");
  const [folder, ...rest] = args.positional;
  if (folder === undefined) throw wrongArgument("missing <folder>: the project folder, which has index.ts");
  if (rest.length < arity[0] || rest.length > arity[1])
    throw wrongArgument("wrong number of arguments", "run `aula help` for the usage");
  return { folder: path.resolve(cwd, folder), rest };
}

/** Runs project command `command` on `project`, which the CLI entry loaded, with the arguments
 * `rest` after its folder; resolves true when it found no error. `web` is cli.ts's. `cwd` is the
 * working directory of the command line: paths are relative to it. */
export async function run(
  capabilities: Capabilities<
    | EnvCapability
    | FsCapability
    | NarratorCapability
    | LocksCapability
    | LogCapability
    | RenderCapability
    | SpawnCapability
  >,
  cwd: string,
  command: string,
  project: ProjectDefinition,
  rest: readonly string[],
  flags: ReadonlySet<string> = new Set(),
): Promise<boolean> {
  const [first = "", ...more] = rest;
  switch (command) {
    case "check":
      return commands.check(capabilities, cwd, project, rest, flags.has("--json"));
    case "preview":
      return commands.preview(capabilities, cwd, project, path.resolve(cwd, first), more);
    case "export":
      return commands.exportVideo(capabilities, cwd, project, path.resolve(cwd, first));
    case "bundle":
      return commands.bundle(capabilities, project, path.resolve(cwd, first));
    case "script":
      return commands.script(capabilities, cwd, project);
    case "timeline":
      return commands.timeline(capabilities, cwd, project, rest);
    default:
      throw wrongArgument(`unknown command ${command}`, "run `aula help` for the commands");
  }
}

/** The options of `web`: the folder whose projects it shows (absolute; default `cwd`), and the
 * port. */
export function webOptions(cwd: string, args: Args): { root: string; port: number } {
  if (args.positional.length > 1) throw wrongArgument("aula web takes one folder", "run `aula help` for the usage");
  return { root: path.resolve(cwd, args.positional[0] ?? "."), port: args.values.get("--port") ?? 0 };
}

/** The options of `command`. */
export const optionsOf = (command: string): readonly string[] => OPTIONS[command] ?? [];
