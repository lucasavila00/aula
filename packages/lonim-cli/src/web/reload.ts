// The watcher of `lonim web`: when workspace files change, it calls `reload` once with the
// files that changed, after a short quiet time (an editor writes a file in several steps).
// One reload runs at a time; changes made during a reload give one more reload after it.

import path from "node:path";

import type { Capabilities } from "@beff/diy";

import type { ClockCapability, WatchCapability } from "../capabilities.ts";

/** The quiet time after the last change, in seconds. */
export const QUIET = 0.1;

/** The changed files of one reload; null when the system did not name one of them. */
export type Changes = string[] | null;

export interface Watcher {
  /** Watches `folder` and every folder below it, instead of the folder watched before. */
  follow(folder: string): void;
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
  let watched: { folder: string; close(): void } | null = null;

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
    follow: (folder) => {
      if (watched?.folder === folder) return;
      watched?.close();
      const handle = capabilities.watch(folder, changed);
      watched = { folder, close: () => handle.close() };
    },
    close: () => {
      watched?.close();
      watched = null;
    },
  };
}

/** The deepest folder that holds all of `files`. */
export function commonFolder(files: readonly string[]): string {
  const [first, ...rest] = files.map((file) => path.dirname(file));
  if (first === undefined) throw new Error("no files");
  let folder = first;
  for (const other of rest) {
    while (folder !== path.dirname(folder) && other !== folder && !other.startsWith(folder + path.sep)) {
      folder = path.dirname(folder);
    }
  }
  return folder;
}
