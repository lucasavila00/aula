// The command line: usage, arguments and the dispatch to the commands.

import path from "node:path";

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
import type { Project } from "./recipe.ts";
import { allRecipes, loadRecipe } from "./recipe.ts";

export const USAGE = `\
lonim: storyboard-first narrated lonim videos.

<recipe> is a recipe folder, or the name of one in the recipe folders of the project
(package.json "lonim": {"recipes": [...], "output": ...}). <section> is a section
folder name such as 02-how-a-run-feeds-itself, or its number (0 is the title card).
Each section's scene.ts holds its script, storyboard notes and animations; messages
name its lines (scene.ts:line:col).

lonim build <recipe>                  narrate, check, lint, render: the final video
                                          (stops while a move is still todo)
lonim web [--port N] [<recipes-folder> ...]
                                          watch any video in a browser, building it while it plays
                                          (the recipes of the given folders, default all)

lonim script <recipe>                 print the narration script with sources and lines
lonim storyboard <recipe>             print the storyboard notes with lines
lonim check <recipe> [--json]         check the script and storyboard rules
lonim guard <recipe> [<git-ref>]      the spoken text is the same as in <git-ref>
                                          (default origin/main)
lonim timeline <recipe> <section>     each say and move with its line and second
lonim narrate <recipe>                narrate the script
lonim lint <recipe> [--json] [<section> ...]
                                          run the scene code without frames
lonim validate [--json]               every check that does not render, on every recipe
                                          of the project; fails on any error
lonim render <recipe> [--frames] [--draft] [<section> ...]
lonim section <recipe> <section> [--line N] [--final]
                                          render one section, or the paragraph of line N
lonim profile <recipe> [<section>]    one render from scratch: time against video
                                          length, and where it goes
lonim status [<recipe>]               each recipe's stages
lonim review-pack <recipe> [<section>]
                                          per section: move stills, motion sheets,
                                          storyboard entry and script with sources
lonim stills <recipe>                 save one review still per storyboard move
lonim sheet <recipe>                  make contact sheets of the review stills`;

/** The parsed command line after the command. */
export interface Args {
  positional: string[];
  flags: Set<string>;
  values: Map<string, number>;
}

// The options that take a value, with what the value is.
const VALUED: Readonly<Record<string, string>> = { "--line": "a scene.ts line number", "--port": "a port number" };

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
  section: ["--final", "--line"],
  check: ["--json"],
  lint: ["--json"],
  validate: ["--json"],
  web: ["--port"],
};

/** True for the commands that need no project. */
export const isHelp = (command: string | undefined): boolean =>
  command === undefined || command === "help" || command === "-h" || command === "--help";

/** Runs the recipe commands of one command line; resolves true when clean. `web` is cli.ts's. */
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
  project: Project,
  cwd: string,
  command: string,
  args: Args,
): Promise<boolean> {
  const json = args.flags.has("--json");
  // The recipe (first positional) and `min..=max` more positionals.
  const recipeOf = async (min: number, max: number): Promise<[Awaited<ReturnType<typeof loadRecipe>>, string[]]> => {
    const [name, ...rest] = args.positional;
    if (name === undefined) throw new Error(`missing <recipe>\n\n${USAGE}`);
    if (rest.length < min || rest.length > max) throw new Error(`wrong number of arguments\n\n${USAGE}`);
    return [await loadRecipe(capabilities, project, name, cwd), rest];
  };
  const recipe = async (): Promise<Awaited<ReturnType<typeof loadRecipe>>> => (await recipeOf(0, 0))[0];
  switch (command) {
    case "build":
      return commands.build(capabilities, project, await recipe());
    case "narrate":
      return commands.narrate(capabilities, project, await recipe());
    case "check":
      return commands.check(capabilities, project, await recipe(), json);
    case "validate":
      if (args.positional.length) throw new Error(`wrong number of arguments\n\n${USAGE}`);
      return commands.validate(capabilities, project, json);
    case "script":
      return commands.script(capabilities, project, await recipe());
    case "storyboard":
      return commands.storyboard(capabilities, project, await recipe());
    case "guard": {
      const [r, more] = await recipeOf(0, 1);
      return commands.guard(capabilities, project, r, more[0] ?? "origin/main");
    }
    case "timeline": {
      const [r, more] = await recipeOf(1, 1);
      return commands.timeline(capabilities, project, r, more[0] ?? "");
    }
    case "lint": {
      const [r, only] = await recipeOf(0, Infinity);
      return commands.lint(capabilities, project, r, only, json);
    }
    case "render": {
      const [r, only] = await recipeOf(0, Infinity);
      return commands.renderCommand(
        capabilities,
        project,
        r,
        args.flags.has("--frames"),
        only,
        args.flags.has("--draft"),
      );
    }
    case "section": {
      const [r, more] = await recipeOf(1, 1);
      return commands.section(
        capabilities,
        project,
        r,
        more[0] ?? "",
        args.flags.has("--final"),
        args.values.get("--line") ?? null,
      );
    }
    case "profile": {
      const [r, more] = await recipeOf(0, 1);
      return commands.profile(capabilities, project, r, more[0] ?? null);
    }
    case "status": {
      const [name, ...rest] = args.positional;
      if (rest.length) throw new Error(`wrong number of arguments\n\n${USAGE}`);
      const recipes =
        name === undefined
          ? await allRecipes(capabilities, project)
          : [await loadRecipe(capabilities, project, name, cwd)];
      return commands.status(capabilities, project, recipes);
    }
    case "review-pack": {
      const [r, more] = await recipeOf(0, 1);
      return commands.reviewPack(capabilities, project, r, more[0] ?? null);
    }
    case "stills":
      return commands.stills(capabilities, project, await recipe());
    case "sheet":
      return commands.sheet(capabilities, await recipe());
    default:
      throw new Error(`unknown command ${command}\n\n${USAGE}`);
  }
}

/** The options of `web`: the recipe folders (default all of the project's) and the port. */
export function webOptions(project: Project, cwd: string, args: Args): { folders: string[]; port: number } {
  const folders = args.positional.length ? args.positional.map((f) => path.resolve(cwd, f)) : project.recipes;
  return { folders, port: args.values.get("--port") ?? 0 };
}

/** The options of `command`. */
export const optionsOf = (command: string): readonly string[] => OPTIONS[command] ?? [];
