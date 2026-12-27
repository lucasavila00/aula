// The check of `aula build`, whose lines it prints, and the file of a thumbnail. A failure that stops a command is thrown
// where it happens and goes up to the CLI entry, which prints it.
//
// The other commands that check or draw a project are in the native code.

import type { LogCapability } from "aula-engine/capability";
import path from "node:path";

import type { Capabilities } from "@beff/diy";

import {
  type AssetsCapability,
  type BuildCheck,
  type BuildSave,
  type Diagnostic,
  type Either,
  Problems,
  type ProjectChecked,
  type RunStorageCapability,
  type SavedFiles,
  type SceneFile,
} from "aula-engine";
import type { FsCapability } from "aula-project/program";
import type {
  Answer,
  ChecksCapability,
  CommandProjectCapability,
  DrawCapability,
  ProjectCapability,
} from "./capabilities.ts";
import { projectSteps, type Steps } from "./steps.ts";

/** Writes the scene file `file`, and the files of its pictures in the same folder, each with its
 * name: the renderer reads them there. */
async function writeScene(
  capabilities: Capabilities<FsCapability>,
  file: string,
  { bytes, pictures }: SceneFile,
): Promise<void> {
  await capabilities.fs.writeFile(file, bytes);
  for (const picture of pictures) {
    await capabilities.fs.writeFile(path.join(path.dirname(file), picture.name), picture.bytes);
  }
}

/** Writes the first frame of `scene`, a thumbnail or a drawing, into the PNG file `file`. Its scene file goes into the
 * folder `work`. */
export async function writeFirstFrame(
  capabilities: Capabilities<DrawCapability | FsCapability>,
  scene: SceneFile,
  work: string,
  file: string,
): Promise<void> {
  const at = path.join(work, "first-frame.scene");
  await writeScene(capabilities, at, scene);
  await capabilities.fs.writeFile(file, await capabilities.draw.firstFrame(at));
}

/** The function that shows each line of the progress of the native code. */
function progressOf(capabilities: Capabilities<LogCapability>): (line: string, working: boolean) => void {
  return (line, working) => (working ? capabilities.log.working?.(line) : capabilities.log.progress?.(line));
}

/** Prints the last lines of a check. */
function printLines(capabilities: Capabilities<LogCapability>, lines: readonly string[]): void {
  capabilities.log.progress?.(null);
  for (const line of lines) capabilities.log.out(line);
}

/** Prints what the code of the chapters wrote. */
function printChapters(capabilities: Capabilities<LogCapability>, printed: Answer<unknown>["printed"]): void {
  for (const { message, text } of printed) {
    if (message) capabilities.log.err(text.replace(/\n$/, ""));
    else capabilities.log.write(text);
  }
}

/** What the check of `aula build` gives: `drawn` has the scene of the thumbnail of each video, by its id, and `steps` does
 * the next steps on the videos. */
type ProjectCheck = ProjectChecked & { drawn: ReadonlyMap<string, SceneFile>; steps: Steps };

/** Writes the saved files of the videos of the open project (`Checks.save`): their names and the record of each video. */
export async function saveProject(
  capabilities: Capabilities<ChecksCapability | LogCapability>,
  build: BuildSave,
  steps: Steps,
): Promise<SavedFiles> {
  const { value, printed } = await capabilities.checks.save(build, steps, progressOf(capabilities));
  printChapters(capabilities, printed);
  if (value._tag === "Left") throw new Problems(value.left);
  return value.right;
}

/** The check of the open project for `aula build`, whose lines it prints. A Left has the errors of a project that does not
 * load. */
export async function checkProject(
  capabilities: Capabilities<
    | AssetsCapability
    | ChecksCapability
    | CommandProjectCapability
    | FsCapability
    | LogCapability
    | ProjectCapability
    | RunStorageCapability
  >,
  build: BuildCheck,
): Promise<Either<Diagnostic[], ProjectCheck>> {
  capabilities.log.progress?.("loading the videos");
  const drawn = new Map<string, SceneFile>();
  const steps = await projectSteps(capabilities, drawn);
  const { value, printed } = await capabilities.checks.project(build, steps, progressOf(capabilities));
  printChapters(capabilities, printed);
  if (value._tag === "Left") return value;
  printLines(capabilities, value.right.lines);
  return { _tag: "Right", right: { ...value.right, drawn, steps } };
}
