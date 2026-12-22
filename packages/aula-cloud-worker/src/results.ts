// The result of a build: one file in R2 at builds/<build id>.json, written one time when the build ends
// (ADR 33, ADR 39; docs/contracts/stored-data.md). A build has no other file of its own.

import type { Capabilities } from "@beff/diy";
import type { BuildStep, HostData, NarratorPick, Snapshot } from "aula-cloud-core";
import { once, type RunStorageCapability } from "aula-engine/run-storage";

import type { BindingsCapability } from "./capabilities.ts";
import { ifAbsent } from "./r2.ts";

/** Why a build has no site. `failed`: the video or the repository is wrong, and a new commit fixes it.
 * `stopped`: the install stopped it (a deploy, a deadline), and a retry runs it again. */
export interface Failure {
  readonly state: "failed" | "stopped";
  readonly errors: string;
}

/** The site of a build that passed, with its audio in R2. */
export interface Passed {
  readonly state: "passed";
  /** `<site id>`. */
  readonly site: string;
  /** The ids of the videos of the site. */
  readonly videos: readonly string[];
  /** The narrator pick of each video, by video id. */
  readonly narrators: Readonly<Record<string, NarratorPick>>;
  /** The voices that have cues: their names and descriptions stay even when the install no longer
   * offers a voice. */
  readonly preparedVoices: HostData["narration"]["narrators"];
  /** `snapshot` of the metadata file of `aula build`. */
  readonly snapshot: Snapshot;
}

/** The end of a build. `refused`: over `buildsPerPersonPerHour`, so it did not start. */
export type Outcome = Passed | Failure | { readonly state: "refused"; readonly errors: string };

/** The file of a build: its end, and the time of each step that ran. */
export type BuildResult = Outcome & { readonly steps: readonly BuildStep[] };

const resultKey = (id: string): string => `builds/${id}.json`;

/** The result of the build `id`, or null while it is not ended. */
export async function readResult(
  capabilities: Capabilities<BindingsCapability>,
  id: string,
): Promise<BuildResult | null | undefined> {
  const object = await capabilities.bindings.BUNDLES.get(resultKey(id));
  // The app wrote it.
  return object == null ? null : object.json<BuildResult>();
}

/** `readResult`, one time for each request. */
export function getResultMemoized(
  capabilities: Capabilities<BindingsCapability | RunStorageCapability>,
  id: string,
): Promise<BuildResult | null | undefined> {
  return once(capabilities, `result:${id}`, () => readResult(capabilities, id));
}

/** Writes the result of the build `id` when R2 has none, and gives the result that R2 has after it: the
 * first write wins. */
export async function writeResult(
  capabilities: Capabilities<BindingsCapability>,
  id: string,
  result: BuildResult,
): Promise<BuildResult> {
  const written = await capabilities.bindings.BUNDLES.put(resultKey(id), JSON.stringify(result), ifAbsent());
  if (written != null) return result;
  const stored = await readResult(capabilities, id);
  if (stored == null) throw new Error(`R2 refused the result of ${id} and has none`);
  return stored;
}

const seconds = (ms: number): string => `${String(Math.round(ms / 1000))} s`;

/** The steps of a build as one line of list: `npm ci 31 s · aula check 6 s (total 37 s)`. */
export function stepLine(steps: readonly BuildStep[]): string {
  const total = steps.reduce((sum, { ms }) => sum + ms, 0);
  return `${steps.map(({ step, ms }) => `${step} ${seconds(ms)}`).join(" · ")} (total ${seconds(total)})`;
}
