// The options of each command from its arguments (`Command`, crates/aula-command), and the dispatch to the
// commands of one video.

import type { LogCapability } from "aula-engine/capability";
import path from "node:path";

import type { Capabilities } from "@beff/diy";

import type { ResolvedVideo } from "@beff/aula";
import { wrongArgument, type AssetsCapability, getEngine, type Host, type RunStorageCapability } from "aula-engine";
import type { Command } from "aula-engine/command";
import type { DrawCapability, EnvCapability, FfmpegCapability } from "./capabilities.ts";
import type { SiteCapability, FsCapability } from "aula-project/program";
import type { ChapterWork } from "aula-video";
import type { NarratorCapability } from "aula-voice";
import type { ChapterPrint } from "./chapter-isolates.ts";
import * as commands from "./commands.ts";

/** The repository of a command (absolute): the current folder `cwd`, or the folder of `--repository`. */
export const repositoryOf = (cwd: string, { repository }: Command): string => path.resolve(cwd, repository ?? ".");

/** The required argument at `index` of a command: the parser checked that it is there. */
export function argumentAt({ positional }: Command, index: number): string {
  const value = positional[index];
  if (value == null) throw new Error(`no argument ${String(index)}: the parser checks the arguments`);
  return value;
}

/** Runs `command`, whose name is `name`, on `project`, which the CLI entry loaded; resolves true when it found no error. `cwd` is the
 * working directory of the command line: paths are relative to it. `work` does the steps of its chapters. */
export async function run(
  capabilities: Capabilities<
    | AssetsCapability
    | DrawCapability
    | EnvCapability
    | FfmpegCapability
    | FsCapability
    | RunStorageCapability
    | LogCapability
    | NarratorCapability
    | SiteCapability
  >,
  cwd: string,
  name: "timeline" | "preview" | "export",
  command: Command,
  project: ResolvedVideo,
  files: Host,
  work: ChapterWork & ChapterPrint,
): Promise<boolean> {
  const { positional } = command;
  switch (name) {
    case "preview": {
      // `preview` times the cues with the durations of the live voice (#1384).
      const out = path.resolve(cwd, argumentAt(command, 0));
      return commands.preview(capabilities, cwd, project, out, positional.slice(1), command.noGuides, files, work);
    }
    case "export": {
      const format = getEngine(capabilities).engine.exportFormat(
        command.resolution ?? undefined,
        command.fps ?? undefined,
      );
      const file = argumentAt(command, 0);
      return commands.exportVideo(capabilities, cwd, project, file, format, command.captions, files, work);
    }
    case "timeline":
      // `timeline` times the cues with the durations of the live voice (#1384).
      return commands.timeline(capabilities, project, positional, command.json, files, work);
  }
}

/** The options of `build`: the repository and the output folder (absolute), the base path (null: the
 * site works at any path), `--copy-cdn`, `--prebuilt`, and the optional cloud options
 * `--for-server` and `--thumbnails`. A host makes the final sounds of a site with `--for-server`. */
export function buildOptions(
  cwd: string,
  command: Command,
): {
  folder: string;
  out: string;
  base: string | null | undefined;
  copyCdn: boolean;
  prebuilt: boolean;
  forServer: string | null | undefined;
  thumbnails: string | null | undefined;
} {
  const { base, copyCdn, forServer, prebuilt, thumbnails } = command;
  if (prebuilt && forServer != null)
    throw wrongArgument(
      "--prebuilt and --for-server cannot be together: the host makes the final sounds of a site with --for-server",
      "leave out one of them",
    );
  return {
    folder: repositoryOf(cwd, command),
    out: path.resolve(cwd, argumentAt(command, 0)),
    base,
    copyCdn,
    prebuilt,
    forServer: forServer == null ? null : path.resolve(cwd, forServer),
    thumbnails: thumbnails == null ? null : path.resolve(cwd, thumbnails),
  };
}
