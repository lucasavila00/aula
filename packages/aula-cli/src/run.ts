// The command line: usage, arguments and the dispatch to the commands.

import path from "node:path";

import type { Capabilities } from "@beff/diy";

import type {
  EngineCapability,
  EnvCapability,
  FsCapability,
  KokoroCapability,
  LocksCapability,
  LogCapability,
  RenderCapability,
  RunnerCapability,
  SpawnCapability,
} from "./capabilities.ts";
import * as commands from "./commands.ts";
import type { Project } from "./project.ts";
import { wrongArgument } from "./problems.ts";

export const USAGE = `\
aula: storyboard-first narrated aula videos.

<folder> is a project folder: it has index.ts, which exports
defineProject({ title, theme, chapters }). <chapter> is a chapter name such as
01-double-the-side (its number and the slug of its heading), or title (the
title card). Each chapter module holds its script, storyboard notes and
animations; messages name its lines (file:line:col).

aula check <folder> [<chapter> ...] [--json]
                                          every check that draws no frames
aula preview <folder> <out> [<chapter>[:<line>] ...]
                                          pictures for review at 5 fps: per chapter, the
                                          video, stills, contact sheets and moves.md
aula render <folder> <file.mp4>       the final video at 15 fps, narrated in this run,
                                          and <file>.srt
aula web [<folder>] [--port N]        the web app for each subfolder with index.ts, and the
                                          folder itself if it has one (default: the current
                                          folder); also the narration API (POST /speak)
aula bundle <folder> <file.zip>       the project zip: the project folder, and the
                                          packages it imports, to share or host
aula script <folder>                  print the narration text with lines
aula timeline <folder> [<chapter> ...]
                                          print each say and move with its line, second
                                          and note

Errors make the exit code 1. Warnings do not change it.`;

/** The parsed command line after the command. */
export interface Args {
  positional: string[];
  flags: Set<string>;
  values: Map<string, number>;
}

// The options that take a value, with what the value is.
const VALUED: Readonly<Record<string, string>> = {
  "--port": "a port number",
};

/** Parses the arguments after the command; `allowed` are its options. */
export function parse(argv: readonly string[], allowed: readonly string[]): Args {
  const args: Args = { positional: [], flags: new Set(), values: new Map() };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] ?? "";
    const what = VALUED[arg];
    if (what !== undefined && allowed.includes(arg)) {
      i += 1;
      const value = argv[i];
      if (value === undefined) throw wrongArgument(`${arg} needs ${what}`);
      if (!/^[0-9]+$/.test(value)) throw wrongArgument(`${arg} ${value} is not a number`);
      args.values.set(arg, Number(value));
    } else if (arg.startsWith("--")) {
      if (!allowed.includes(arg))
        throw wrongArgument(`unknown option ${arg}`, "run `aula help` for the options of each command");
      args.flags.add(arg);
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

/** Runs the project commands of one command line; resolves true when it found no error. `web`
 * is cli.ts's. `cwd` is the working directory of the command line: paths are relative to it. */
export async function run(
  capabilities: Capabilities<
    | EngineCapability
    | EnvCapability
    | FsCapability
    | KokoroCapability
    | LocksCapability
    | LogCapability
    | RenderCapability
    | RunnerCapability
    | SpawnCapability
  >,
  cwd: string,
  command: string,
  args: Args,
): Promise<boolean> {
  // The project folder (first positional) and `min..=max` more positionals.
  const projectOf = async (min: number, max: number): Promise<[Project, string[]]> => {
    const [folder, ...rest] = args.positional;
    if (folder === undefined) throw wrongArgument("missing <folder>: the project folder, which has index.ts");
    if (rest.length < min || rest.length > max)
      throw wrongArgument("wrong number of arguments", "run `aula help` for the usage");
    return [await capabilities.runner.project(path.resolve(cwd, folder)), rest];
  };
  switch (command) {
    case "check": {
      const [r, only] = await projectOf(0, Infinity);
      return commands.check(capabilities, cwd, r, only, args.flags.has("--json"));
    }
    case "preview": {
      const [r, [out = "", ...only]] = await projectOf(1, Infinity);
      return commands.preview(capabilities, cwd, r, path.resolve(cwd, out), only);
    }
    case "render": {
      const [r, [file = ""]] = await projectOf(1, 1);
      return commands.render(capabilities, cwd, r, path.resolve(cwd, file));
    }
    case "bundle": {
      const [r, [file = ""]] = await projectOf(1, 1);
      return commands.bundle(capabilities, r, path.resolve(cwd, file));
    }
    case "script":
      return commands.script(capabilities, cwd, (await projectOf(0, 0))[0]);
    case "timeline": {
      const [r, only] = await projectOf(0, Infinity);
      return commands.timeline(capabilities, cwd, r, only);
    }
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
