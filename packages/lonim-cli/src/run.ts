// The command line: usage, arguments and the dispatch to the commands.

import type { Capabilities } from "@beff/diy";

import type {
  ClockCapability,
  EngineCapability,
  EnvCapability,
  FsCapability,
  LocksCapability,
  LogCapability,
  NativeCapability,
  RunnerCapability,
  SpawnCapability,
} from "./capabilities.ts";
import * as commands from "./commands.ts";
import type { Project, Workspace } from "./project.ts";
import { pickProject } from "./project.ts";

export const USAGE = `\
lonim: storyboard-first narrated lonim videos.

<project> is the slug of a project's title, such as bank-funding-and-solvency, or its
index in the list that the workspace's entry module exports (package.json "lonim":
{"entry": ..., "output": ..., "theme": ...}). <chapter> is a chapter name such as
02-how-a-run-feeds-itself (its number and the slug of its heading), or its number
(0 is the title card). Each chapter's scene module holds its script, storyboard notes
and animations; messages name its lines (file:line:col).

lonim build <project>                  narrate, check, lint, render: the final video
                                          (stops while a move is still todo)
lonim web [--port N]                   the web app: watch any video in a browser, built while
                                          it plays; also the narration API (POST /speak)

lonim script <project>                 print the narration script with sources and lines
lonim storyboard <project>             print the storyboard notes with lines
lonim check <project> [--json]         check the script and storyboard rules
lonim guard <project> [<git-ref>]      the spoken text is the same as in <git-ref>
                                          (default origin/main)
lonim timeline <project> <chapter>     each say and move with its line and second
lonim narrate <project>                narrate the script
lonim lint <project> [--json] [<chapter> ...]
                                          run the scene code without frames
lonim validate [--json]               every check that does not render, on every project
                                          of the workspace; fails on any error
lonim render <project> [--frames] [--draft] [<chapter> ...]
lonim chapter <project> <chapter> [--line N] [--final]
                                          render one chapter, or the paragraph of line N
lonim profile <project> [<chapter>]    one render from scratch: time against video
                                          length, and where it goes
lonim status [<project>]               each project's stages
lonim review-pack <project> [<chapter>]
                                          per chapter: move stills, motion sheets,
                                          storyboard entry and script with sources
lonim stills <project>                 save one review still per storyboard move
lonim sheet <project>                  make contact sheets of the review stills`;

/** The parsed command line after the command. */
export interface Args {
  positional: string[];
  flags: Set<string>;
  values: Map<string, number>;
}

// The options that take a value, with what the value is.
const VALUED: Readonly<Record<string, string>> = { "--line": "a scene module line number", "--port": "a port number" };

/** Parses the arguments after the command; `allowed` are its options. */
export function parse(argv: readonly string[], allowed: readonly string[]): Args {
  const args: Args = { positional: [], flags: new Set(), values: new Map() };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] ?? "";
    const what = VALUED[arg];
    if (what !== undefined && allowed.includes(arg)) {
      i += 1;
      const value = argv[i];
      if (value === undefined) throw new Error(`${arg} needs ${what}`);
      if (!/^[0-9]+$/.test(value)) throw new Error(`${arg} ${value} is not a number`);
      args.values.set(arg, Number(value));
    } else if (arg.startsWith("--")) {
      if (!allowed.includes(arg)) throw new Error(`unknown option ${arg}\n\n${USAGE}`);
      args.flags.add(arg);
    } else {
      args.positional.push(arg);
    }
  }
  return args;
}

const OPTIONS: Readonly<Record<string, readonly string[]>> = {
  render: ["--frames", "--draft"],
  chapter: ["--final", "--line"],
  check: ["--json"],
  lint: ["--json"],
  validate: ["--json"],
  web: ["--port"],
};

/** True for the commands that need no workspace. */
export const isHelp = (command: string | undefined): boolean =>
  command === undefined || command === "help" || command === "-h" || command === "--help";

/** Runs the project commands of one command line; resolves true when clean. `web` is cli.ts's. */
export async function run(
  capabilities: Capabilities<
    | ClockCapability
    | EngineCapability
    | EnvCapability
    | FsCapability
    | LocksCapability
    | LogCapability
    | NativeCapability
    | RunnerCapability
    | SpawnCapability
  >,
  workspace: Workspace,
  command: string,
  args: Args,
): Promise<boolean> {
  const json = args.flags.has("--json");
  // The project (first positional) and `min..=max` more positionals.
  const projectOf = async (min: number, max: number): Promise<[Project, string[]]> => {
    const [name, ...rest] = args.positional;
    if (name === undefined) throw new Error(`missing <project>\n\n${USAGE}`);
    if (rest.length < min || rest.length > max) throw new Error(`wrong number of arguments\n\n${USAGE}`);
    return [pickProject(await capabilities.runner.projects(), name), rest];
  };
  const project = async (): Promise<Project> => (await projectOf(0, 0))[0];
  switch (command) {
    case "build":
      return commands.build(capabilities, workspace, await project());
    case "narrate":
      return commands.narrate(capabilities, workspace, await project());
    case "check":
      return commands.check(capabilities, workspace, await project(), json);
    case "validate":
      if (args.positional.length) throw new Error(`wrong number of arguments\n\n${USAGE}`);
      return commands.validate(capabilities, workspace, json);
    case "script":
      return commands.script(capabilities, workspace, await project());
    case "storyboard":
      return commands.storyboard(capabilities, workspace, await project());
    case "guard": {
      const [r, more] = await projectOf(0, 1);
      return commands.guard(capabilities, workspace, r, more[0] ?? "origin/main");
    }
    case "timeline": {
      const [r, more] = await projectOf(1, 1);
      return commands.timeline(capabilities, workspace, r, more[0] ?? "");
    }
    case "lint": {
      const [r, only] = await projectOf(0, Infinity);
      return commands.lint(capabilities, workspace, r, only, json);
    }
    case "render": {
      const [r, only] = await projectOf(0, Infinity);
      return commands.renderCommand(
        capabilities,
        workspace,
        r,
        args.flags.has("--frames"),
        only,
        args.flags.has("--draft"),
      );
    }
    case "chapter": {
      const [r, more] = await projectOf(1, 1);
      return commands.chapter(
        capabilities,
        workspace,
        r,
        more[0] ?? "",
        args.flags.has("--final"),
        args.values.get("--line") ?? null,
      );
    }
    case "profile": {
      const [r, more] = await projectOf(0, 1);
      return commands.profile(capabilities, workspace, r, more[0] ?? null);
    }
    case "status": {
      const [name, ...rest] = args.positional;
      if (rest.length) throw new Error(`wrong number of arguments\n\n${USAGE}`);
      const all = await capabilities.runner.projects();
      const projects = name === undefined ? all : [pickProject(all, name)];
      return commands.status(capabilities, workspace, projects);
    }
    case "review-pack": {
      const [r, more] = await projectOf(0, 1);
      return commands.reviewPack(capabilities, workspace, r, more[0] ?? null);
    }
    case "stills":
      return commands.stills(capabilities, workspace, await project());
    case "sheet":
      return commands.sheet(capabilities, await project());
    default:
      throw new Error(`unknown command ${command}\n\n${USAGE}`);
  }
}

/** The options of `web`: the port. */
export function webOptions(args: Args): { port: number } {
  if (args.positional.length) throw new Error(`lonim web takes no project: the page lists them all\n\n${USAGE}`);
  return { port: args.values.get("--port") ?? 0 };
}

/** The options of `command`. */
export const optionsOf = (command: string): readonly string[] => OPTIONS[command] ?? [];
