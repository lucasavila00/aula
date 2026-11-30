// The watcher of `lonim web`: when files in the watched folders change, it calls `reload` once with the
// files that changed, after a short quiet time (an editor writes a file in several steps).
// One reload runs at a time; changes made during a reload give one more reload after it.

import type { Capabilities } from "@beff/diy";

import type { ClockCapability, WatchCapability } from "../capabilities.ts";

/** The quiet time after the last change, in seconds. */
export const QUIET = 0.1;

/** The changed files of one reload; null when the system did not name one of them. */
export type Changes = string[] | null;

export interface Watcher {
  /** Watches the files of `folders`, instead of the folders watched before. */
  follow(folders: readonly string[]): void;
  /** Stops watching. */
  close(): void;
}

export function watcher(
  capabilities: Capabilities<ClockCapability | WatchCapability>,
  /** Must not throw. */
  reload: (files: Changes) => Promise<void>,
): Watcher {
  let pending: Set<string> | null = new Set();
  let dirty = false;
  /** The quiet time that the last change started. */
  let quiet: AbortSignal | null = null;
  let running = false;
  const watched = new Map<string, { close(): void }>();

  const fire = (): void => {
    if (running || !dirty) return;
    const files = pending === null ? null : [...pending].toSorted();
    pending = new Set();
    dirty = false;
    running = true;
    void reload(files).finally(() => {
      running = false;
      if (quiet === null) fire();
    });
  };

  const changed = (file: string | null): void => {
    if (file === null) pending = null;
    else pending?.add(file);
    dirty = true;
    const signal = capabilities.clock.timeout(QUIET);
    quiet = signal;
    signal.addEventListener(
      "abort",
      () => {
        if (quiet !== signal) return;
        quiet = null;
        fire();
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
