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
import type { Project, Workspace } from "./project.ts";
import { wrongArgument } from "./problems.ts";
import { pickProject } from "./project.ts";

export const USAGE = `\
aula: storyboard-first narrated aula videos.

A project is a folder projects/<name>/ with index.ts, which exports
defineProject({ title, theme, chapters }). The workspace is the folder that has
projects/. <project> is the slug of a project's title, such as first-video.
<chapter> is a chapter name such as 01-double-the-side (its number
and the slug of its heading), or title (the title card). Each chapter module holds its script, storyboard notes
and animations; messages name its lines (file:line:col).

aula check [<project> [<chapter> ...]] [--json]
                                          every check that draws no frames; with no
                                          project, on every project of the workspace
aula preview <project> <folder> [<chapter>[:<line>] ...]
                                          pictures for review at 5 fps: per chapter, the
                                          video, stills, contact sheets and moves.md
aula render <project> <file.mp4>      the final video at 15 fps, narrated in this run,
                                          and <file>.srt
aula web [--port N]                   the web app: watch any video in a browser, built while
                                          it plays; also the narration API (POST /speak)
aula bundle <project> <file.zip>      the project zip: the project folder, and the
                                          packages it imports, to share or host
aula script <project>                 print the narration text with lines
aula timeline <project> [<chapter> ...]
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

/** True for the commands that need no workspace. */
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
  workspace: Workspace,
  cwd: string,
  command: string,
  args: Args,
): Promise<boolean> {
  // The project (first positional) and `min..=max` more positionals.
  const projectOf = async (min: number, max: number): Promise<[Project, string[]]> => {
    const [name, ...rest] = args.positional;
    const projects = await capabilities.runner.projects();
    if (name === undefined)
      throw wrongArgument(`missing <project>: use one of [${projects.map((p) => p.slug).join(", ")}]`);
    if (rest.length < min || rest.length > max)
      throw wrongArgument("wrong number of arguments", "run `aula help` for the usage");
    return [pickProject(projects, name), rest];
  };
  const project = async (): Promise<Project> => (await projectOf(0, 0))[0];
  switch (command) {
    case "check": {
      const [name, ...only] = args.positional;
      const all = await capabilities.runner.projects();
      const projects = name === undefined ? all : [pickProject(all, name)];
      return commands.check(capabilities, workspace, projects, only, args.flags.has("--json"));
    }
    case "preview": {
      const [r, [folder = "", ...only]] = await projectOf(1, Infinity);
      return commands.preview(capabilities, workspace, r, path.resolve(cwd, folder), only);
    }
    case "render": {
      const [r, [file = ""]] = await projectOf(1, 1);
      return commands.render(capabilities, workspace, r, path.resolve(cwd, file));
    }
    case "bundle": {
      const [r, [file = ""]] = await projectOf(1, 1);
      return commands.bundle(capabilities, workspace, r, path.resolve(cwd, file));
    }
    case "script":
      return commands.script(capabilities, workspace, await project());
    case "timeline": {
      const [r, only] = await projectOf(0, Infinity);
      return commands.timeline(capabilities, workspace, r, only);
    }
    default:
      throw wrongArgument(`unknown command ${command}`, "run `aula help` for the commands");
  }
}

/** The options of `web`: the port. */
export function webOptions(args: Args): { port: number } {
  if (args.positional.length) throw wrongArgument("aula web takes no project: the page lists them all");
  return { port: args.values.get("--port") ?? 0 };
}

/** The options of `command`. */
export const optionsOf = (command: string): readonly string[] => OPTIONS[command] ?? [];
