// The chunks of the web app that do not load, for example after a new version of the server. Vite sends `vite:preloadError` for each, and
// its `import()` then rejects with the same error. The error waits for the answer of the server.

import type { AskVersion } from "./new-version.ts";

/** What the page does with its missing chunks. */
export interface MissingChunks {
  /** The error `error` of a chunk that did not load. */
  missing(error: unknown): void;
  /** True while `error` waits for the answer: the page does not show it. */
  waits(error: unknown): boolean;
}

/** The missing chunks of a page: `ask` asks for a new version, and `show` shows an error. */
export function missingChunks(ask: AskVersion, show: (error: unknown) => void): MissingChunks {
  const waiting = new Set<unknown>();
  return {
    missing: (error) => {
      waiting.add(error);
      ask(() => {
        waiting.delete(error);
        show(error);
      });
    },
    waits: (error) => waiting.has(error),
  };
}
