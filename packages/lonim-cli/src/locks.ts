// The process locks. Each lock is an exclusive transaction on a lock file, with Node's SQLite
// (`node:sqlite`, which locks the file with the OS's POSIX locks). The OS releases a lock when
// its process ends for any reason, so a crash leaves no stale lock.
// - heavy (`~/.cache/lonim/heavy.lock`): one heavy job on this host at a time (a narration or
//   the frame renders of one command). It waits. The jobs of one process share it.
// - project (`.cache/lonim/<slug>.lock` in the working directory): one narration or render of a
//   project at a time. A second one fails at once.

import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as sleep } from "node:timers/promises";

import type { Capabilities } from "@beff/diy";

import type { FsCapability, LocksLike, LogCapability, Release } from "./capabilities.ts";

/** How often a waiting heavy lock asks again, in milliseconds. */
const RETRY = 500;

/** SQLite's "database is locked". */
const SQLITE_BUSY = 5;

/** Holds the lock of `file`, or returns null when another process holds it. */
function tryLock(file: string): DatabaseSync | null {
  const db = new DatabaseSync(file, { timeout: 0 });
  try {
    db.exec("BEGIN EXCLUSIVE");
    return db;
  } catch (e) {
    db.close();
    if (e instanceof Error && "errcode" in e && e.errcode === SQLITE_BUSY) return null;
    throw e;
  }
}

/** The locks of one process: the heavy lock at `heavy`, the project locks in `projects`. */
export function createLocks(
  capabilities: Capabilities<FsCapability | LogCapability>,
  files: { heavy: string; projects: string },
): LocksLike {
  // The heavy lock is shared inside this process: held while any holder remains.
  const heavy = {
    count: 0,
    held: null as Promise<DatabaseSync> | null,
    waiting: false,
    waiters: new Set<() => void>(),
  };

  const acquireHeavy = async (): Promise<DatabaseSync> => {
    await capabilities.fs.mkdir(path.dirname(files.heavy), { recursive: true });
    for (;;) {
      const db = tryLock(files.heavy);
      if (db !== null) {
        if (heavy.waiting) capabilities.log.err("Acquired lock 'heavy'");
        return db;
      }
      if (!heavy.waiting) {
        heavy.waiting = true;
        capabilities.log.err(`Waiting for lock 'heavy': ${files.heavy}`);
        for (const f of heavy.waiters) f();
        heavy.waiters.clear();
      }
      await sleep(RETRY);
    }
  };

  return {
    async heavy({ onWait }): Promise<Release> {
      heavy.count += 1;
      if (onWait) {
        if (heavy.waiting) onWait();
        else heavy.waiters.add(onWait);
      }
      let held: Promise<DatabaseSync>;
      try {
        held = heavy.held ??= acquireHeavy();
        await held;
      } catch (e) {
        heavy.count -= 1;
        heavy.held = null;
        throw e;
      } finally {
        if (onWait) heavy.waiters.delete(onWait);
      }
      let released = false;
      return async () => {
        if (released) return;
        released = true;
        heavy.count -= 1;
        if (heavy.count > 0) return;
        heavy.held = null;
        heavy.waiting = false;
        (await held).close();
      };
    },
    async project(slug): Promise<Release> {
      await capabilities.fs.mkdir(files.projects, { recursive: true });
      const file = path.join(files.projects, `${slug}.lock`);
      const db = tryLock(file);
      if (db === null) {
        throw new Error(`Another narration or render of ${slug} is running (another process holds the lock ${file})`);
      }
      let released = false;
      return () => {
        if (!released) db.close();
        released = true;
        return Promise.resolve();
      };
    },
  };
}
