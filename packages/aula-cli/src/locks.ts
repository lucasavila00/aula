// The process locks. Each lock is an exclusive transaction on a lock file, with Node's SQLite
// (`node:sqlite`, which locks the file with the OS's POSIX locks). The OS releases a lock when
// its process ends for any reason, so a crash leaves no stale lock.
// The heavy lock (`~/.cache/aula/heavy.lock`): one heavy job on this host at a time (a narration
// or the frame renders of one command). It waits, and asks again every RETRY ms. The jobs of one
// process share it. A process that released it waits YIELD ms before it asks again, so that a
// waiting process gets it between two jobs (`aula web` takes it for each chapter).

import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as sleep } from "node:timers/promises";

import type { Capabilities } from "@beff/diy";

import type { ClockCapability, FsCapability, LocksLike, LogCapability, Release } from "./capabilities.ts";

/** How often a waiting heavy lock asks again, in milliseconds. */
const RETRY = 250;

/** How long a process waits after it released the heavy lock before it asks again: longer than
 * RETRY, so that a waiting process asks in between. */
const YIELD = 4 * RETRY;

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

/** The locks of one process: the heavy lock at the file `file`. */
export function createLocks(
  capabilities: Capabilities<ClockCapability | FsCapability | LogCapability>,
  file: string,
): LocksLike {
  // The heavy lock is shared inside this process: held while any holder remains.
  const heavy = {
    count: 0,
    held: null as Promise<DatabaseSync> | null,
    waiting: false,
    waiters: new Set<() => void>(),
    /** When this process last released it (clock milliseconds). */
    released: null as number | null,
  };

  const acquireHeavy = async (): Promise<DatabaseSync> => {
    await capabilities.fs.mkdir(path.dirname(file), { recursive: true });
    if (heavy.released !== null) {
      const left = heavy.released + YIELD - capabilities.clock.now();
      if (left > 0) await sleep(left);
    }
    for (;;) {
      const db = tryLock(file);
      if (db !== null) {
        if (heavy.waiting) capabilities.log.err("Acquired lock 'heavy'");
        return db;
      }
      if (!heavy.waiting) {
        heavy.waiting = true;
        capabilities.log.err(`Waiting for lock 'heavy': ${file}`);
        for (const f of heavy.waiters) f();
        heavy.waiters.clear();
      }
      await sleep(RETRY);
    }
  };

  return {
    async heavy({ onWait }): Promise<Release> {
      if (onWait) {
        if (heavy.waiting) onWait();
        else heavy.waiters.add(onWait);
      }
      // The count grows only after the acquire: busy is not a failure (tryLock gives null), so the
      // acquire fails only for a broken cache folder, and the next caller gets the same error.
      let held: Promise<DatabaseSync>;
      try {
        // A holder can release it while this one waits for the promise: then acquire again.
        do {
          held = heavy.held ??= acquireHeavy();
          await held;
        } while (heavy.held !== held);
      } finally {
        if (onWait) heavy.waiters.delete(onWait);
      }
      heavy.count += 1;
      let released = false;
      return async () => {
        if (released) return;
        released = true;
        heavy.count -= 1;
        if (heavy.count > 0) return;
        heavy.held = null;
        heavy.waiting = false;
        (await held).close();
        heavy.released = capabilities.clock.now();
      };
    },
  };
}
