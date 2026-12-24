// The task kinds of the player's worker pool (pool-browser.ts): the task modules by the name that a
// task gives, and the task of an export of one. pool-worker.ts loads these modules.

import type { TaskRef } from "aula-project";

import type { BrowserTaskCapabilities } from "./pool-browser.ts";

/** The task modules of the player's pool, by the name that a task gives (pool-worker.ts loads
 * them). */
export interface TaskModules {
  speech: typeof import("aula-voice/sentence-task");
  /** The speech task on the worker of the thread build of Phonon (phonon-runtime.ts): the first
   * sentence of a Phonon voice on an isolated page. */
  "speech-threads": typeof import("aula-voice/sentence-task");
  build: typeof import("../build/build-task.ts");
  render: typeof import("../render/render-task.ts");
  /** The saved videos of a prebuilt page: only its worker (saved/saved-worker.ts) has it, and no build. */
  saved: typeof import("../saved/saved-task.ts");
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
