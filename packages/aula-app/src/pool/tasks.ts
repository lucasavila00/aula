// The task kinds of the player's worker pool (pool-browser.ts): the task modules by the name that a
// task gives, and the task of an export of one. pool-worker.ts loads these modules.

import type { TaskRef } from "@beff/aula-project/pool";

import type { BrowserTaskCapabilities } from "./pool-browser.ts";

/** The task modules of the player's pool, by the name that a task gives (pool-worker.ts loads
 * them). */
export interface TaskModules {
  cue: typeof import("@beff/aula-narration/cue-task");
  /** The cue task on the worker of the thread build of Phonon (phonon-runtime.ts): the first cue
   * of a Phonon voice on an isolated page. */
  "cue-threads": typeof import("@beff/aula-narration/cue-task");
  build: typeof import("../build/build-task.ts");
  render: typeof import("../render/render-task.ts");
}

/** The argument and the result of the export `N` of the task module `M`: never when it needs more
 * than `BrowserTaskCapabilities` (a task gets no pool). */
type TaskOf<M extends keyof TaskModules, N extends keyof TaskModules[M]> = TaskModules[M][N] extends (
  capabilities: BrowserTaskCapabilities,
  arg: infer A,
) => infer R
  ? TaskRef<A, Awaited<R>>
  : never;

/** The task `name` of the task module `module` of the player's pool. */
export function browserTask<M extends keyof TaskModules, N extends keyof TaskModules[M] & string>(
  module: M,
  name: N,
): TaskOf<M, N> {
  const task: TaskRef<unknown, unknown> = { module, name };
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the types of the argument and the result are only types
  return task as unknown as TaskOf<M, N>;
}
