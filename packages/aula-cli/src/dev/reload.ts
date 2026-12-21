// The watcher of `aula dev`: when files in the watched folders change, it calls `reload` once,
// after a short quiet time (an editor writes a file in several steps), with the paths of the files
// that changed in that time.

import type { ClockCapability } from "aula-engine/capability";
import type { Capabilities } from "@beff/diy";

import type { WatchCapability } from "../capabilities.ts";

/** The quiet time after the last change, in seconds. */
export const QUIET = 0.1;

export interface Watcher {
  /** Watches the files of `folders`, instead of the folders watched before. */
  follow(folders: readonly string[]): void;
  /** Stops watching. */
  close(): void;
}

export function watcher(
  capabilities: Capabilities<ClockCapability | WatchCapability>,
  /** Gets the paths that changed, each one time, in the order of their first change. Must not
   * throw. */
  reload: (paths: readonly string[]) => void,
): Watcher {
  /** The quiet time that the last change started. */
  let quiet: AbortSignal | null | undefined = null;
  /** The paths that changed since the last reload. */
  let paths = new Set<string>();
  const watched = new Map<string, { close(): void }>();

  const changed = (path: string): void => {
    paths.add(path);
    const signal = capabilities.clock.timeout(QUIET);
    quiet = signal;
    signal.addEventListener(
      "abort",
      () => {
        if (quiet !== signal) return;
        quiet = null;
        const batch = [...paths];
        paths = new Set();
        reload(batch);
      },
      { once: true },
    );
  };

  return {
    follow: (folders) => {
      for (const [folder, handle] of watched) {
        if (folders.includes(folder)) continue;
        handle.close();
        watched.delete(folder);
      }
      for (const folder of folders) {
        if (!watched.has(folder)) watched.set(folder, capabilities.watch(folder, changed));
      }
    },
    close: () => {
      for (const handle of watched.values()) handle.close();
      watched.clear();
    },
  };
}
