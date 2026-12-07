// `timeline` and `script` of a project: both load the same timed chapters on the narrator's
// clock. `timeline` prints the agent view; `script` prints the review script for people.

import type { ProjectDefinition } from "@beff/aula-core";
import type { Host } from "@beff/aula-core/run";
import { type CheckClock } from "./check.ts";
import { formatScript, formatTimeline, loadTimed, timelineJson } from "./rows.ts";

/** The text of `timeline` for the chapters named `only` (all when none is given), or with
 * `json` its pace report as one JSON object. Throws
 * Problems for a wrong name, for the title card and for a requested chapter that does not load or draw. */
export async function timelineView(
  project: ProjectDefinition,
  host: Host,
  narrator: CheckClock,
  only: readonly string[],
  json = false,
): Promise<string> {
  const timed = await loadTimed(project, host, narrator, only);
  return json ? timelineJson(timed) : formatTimeline(timed);
}

/** The review script for the chapters named `only` (all when none is given): each chapter with
 * its length, each spoken beat and what is on screen. Throws as `timelineView`. */
export async function scriptView(
  project: ProjectDefinition,
  host: Host,
  narrator: CheckClock,
  only: readonly string[],
): Promise<string> {
  return formatScript(await loadTimed(project, host, narrator, only));
}
