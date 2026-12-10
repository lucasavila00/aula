// The one rule of the workers (#1172): how many tasks to have in work now, so that each group of
// work is made before the time that needs it. The pool uses it with one group that is needed now
// (pool.ts, `workersToStart`): a worker for each task that waits. The player's build uses it with a
// group for each chapter of its window that is not ready (videos.ts, `Build.limit`).
//
// It imports nothing: a group of work and its time are numbers that the caller gives.

/** The estimate of the work can be this many times too low before a group is late. */
export const MARGIN = 2;

/** Work that is needed together, at one time. */
export interface Due {
  /** Seconds on one worker. */
  work: number;
  /** Seconds until it is needed. 0 or less: now. */
  left: number;
}

/** A due that is needed now. */
export const NOW: Due = { work: 1, left: 0 };

/** The fewest workers that make each due in time: the tasks to have in work now. The dues are in
 * the order of their time, and the work adds up in that order: a due is in time only when the dues
 * before it are made too. For each due, `ceil(MARGIN × the work so far / left)`, or all the
 * workers when `left` is 0 or less. The largest of these, and never more than `workers`. No due
 * gives 0. */
export function workersNeeded(dues: readonly Due[], workers: number): number {
  let work = 0;
  let need = 0;
  for (const due of dues) {
    work += due.work;
    need = Math.max(need, due.left > 0 ? Math.ceil((MARGIN * work) / due.left) : workers);
  }
  return Math.min(need, workers);
}
