// The messages of the browser transport of the worker pool, besides the task protocol of the core
// (`ParentMessage`, `WorkerMessage` of `@beff/aula-project/pool`). The page and its workers write
// them in the same run, so each side reads them as their type (AGENTS.md).

import type { ParentMessage, WorkerMessage } from "@beff/aula-project/pool";

/** Page to worker: a task or a shutdown, or the value of a shared name that the worker asked for. */
export type ToWorker = ParentMessage | { readonly kind: "shared"; readonly name: string; readonly value: unknown };

/** Worker to page: the answer of a task, or a question for a shared value, or an error that no
 * code of the worker handled (the page stops the worker; its message and its stack). */
export type FromWorker =
  | WorkerMessage
  | { readonly kind: "want"; readonly name: string }
  | { readonly kind: "crash"; readonly message: string; readonly stack: string };
