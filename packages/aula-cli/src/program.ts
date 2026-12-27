// The steps of a run of a command, on the bag that its entry (bare/run.ts) makes.

import type { Capabilities } from "@beff/diy";

import { videoRun } from "@beff/aula";
import {
  type AssetsCapability,
  type HighlightCapability,
  type Diagnostic,
  diagnosticsOf,
  getEngineMemoized,
  Problems,
  type RunStorageCapability,
  type TexCapability,
} from "aula-engine";
import type { ClockCapability, LogCapability } from "aula-engine/capability";
import type { FsCapability, SiteCapability } from "aula-project/program";
import type { NarratorCapability } from "aula-voice";
import type { Command } from "aula-engine/command";

import type {
  ChecksCapability,
  DrawCapability,
  EnvCapability,
  HostedCapability,
  CommandProjectCapability,
  ProjectCapability,
} from "./capabilities.ts";
import { keepCloud } from "./cloud.ts";
import { buildOptions, repositoryOf } from "./run.ts";
import { noProjectHost } from "./video.ts";
import { openProject } from "./repository-load.ts";

/** What the commands of `runCommand` use. */
type CommandCapability =
  | AssetsCapability
  | ChecksCapability
  | ClockCapability
  | DrawCapability
  | EnvCapability
  | FsCapability
  | HostedCapability
  | LogCapability
  | NarratorCapability
  | CommandProjectCapability
  | ProjectCapability
  | RunStorageCapability
  | SiteCapability;

/** Runs `task` in the aula run of `capabilities`. An error that stops it goes to the log, and the
 * exit code is 1. */
export async function withErrors(
  capabilities: Capabilities<
    AssetsCapability | HighlightCapability | LogCapability | RunStorageCapability | TexCapability
  >,
  task: () => Promise<number>,
): Promise<number> {
  await using _aulaRun = await videoRun(capabilities);
  try {
    return await task();
  } catch (e) {
    // An error of a user module is at its line, from the working directory.
    const engine = await getEngineMemoized(capabilities);
    const text = engine.report.renderDiagnostics(diagnosticsOf(capabilities, e, noProjectHost(capabilities)));
    if (text !== "") capabilities.log.err(text.trimEnd());
    return 1;
  }
}

/** What the host gives of `aula install`: the lines to print, and the errors of the steps that failed. */
export interface Installed {
  readonly lines: readonly string[];
  readonly failed: readonly Diagnostic[];
}

/** Prints each step of `aula install` that was done (or would be done, in a dry run), and throws an error
 * for each step that failed: the exit code. */
export function printInstall(capabilities: Capabilities<LogCapability>, { lines, failed }: Installed): number {
  for (const line of lines) capabilities.log.out(line);
  if (failed.length > 0) throw new Problems([...failed]);
  return 0;
}

/** Runs `command`: the exit code. `install` is the entry's. */
export async function runCommand(
  capabilities: Capabilities<CommandCapability>,
  cwd: string,
  command: Command,
): Promise<number> {
  const { name } = command;
  if (name !== "build") throw new Error(`aula ${name} is not a command of JavaScript on a project`);
  const opened = openProject(capabilities, repositoryOf(cwd, command));
  if (opened._tag === "Right") {
    // The hosted files of the command come from the aula-cloud install of its project, when its aula.json names one.
    keepCloud(capabilities, opened.right.cloud);
  }
  const { runBuild } = await import("./build.ts");
  return (await runBuild(capabilities, cwd, opened, buildOptions(cwd, command))) ? 0 : 1;
}
