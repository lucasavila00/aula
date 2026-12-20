// The hold of a job that is not ended, in the storage of its Durable Object `Job` (ADR 39). The
// hold has the job, its deadline `until` and whether a run took the job. The Job writes the hold
// and sets its alarm before it writes the row of a state, so a row that is not ended always has a
// hold and an alarm. The alarm wakes the Job each minute. It ends the hold when the time is after
// `until`, or when a run took the job and no run is in the instance (a deploy, a crash, `wrangler
// dev` stopped): its job stops, its Container stops and its slot of the gate is free. No I/O here:
// the Job gives its storage, its clock and the end.

/** One holder at a time. */
export interface Lock {
  tail: Promise<void>;
}

export async function locked<T>(lock: Lock, task: () => Promise<T>): Promise<T> {
  const previous = lock.tail;
  const { promise, resolve } = Promise.withResolvers<void>();
  lock.tail = promise;
  await previous;
  using held = { [Symbol.dispose]: resolve };
  return await task();
}

/** The hold of a job: its id ("" before the job of a publish exists), the time (ms) after which
 * the alarm ends it, and whether a run took the job. */
export interface HoldState {
  readonly job: string;
  readonly until: number;
  readonly taken: boolean;
}

/** The hold in the storage of a Job Durable Object, which outlives its instance. */
export interface HoldStore {
  /** The hold, or null when there is none. */
  read(): Promise<HoldState | null | undefined>;
  /** Writes the hold and sets the alarm in one minute, in one atomic write. */
  write(hold: HoldState): Promise<void>;
  /** Deletes the hold and the alarm. */
  clear(): Promise<void>;
  /** Sets the alarm in one minute. */
  wake(): Promise<void>;
}

/** Why the alarm ends a hold. */
export type HoldCause = "deadline" | "run stopped";

/** What ends a hold. */
export interface HoldEnd {
  /** Ends the job `job` as `stopped` (or with its result in R2) when it is not ended. */
  stopJob(job: string, cause: HoldCause): Promise<void>;
  /** Stops the Container of the Job, then releases its slot (or its place in the queue). */
  free(): Promise<void>;
}

/** The hold of one Job Durable Object instance. */
export class Hold {
  private readonly store: HoldStore;
  private readonly end: HoldEnd;
  private readonly now: () => number;
  /** Writes of the hold with the row, and the end of a hold, one at a time. */
  private readonly lock: Lock = { tail: Promise.resolve() };
  private running = false;
  private endedLive = false;

  constructor(store: HoldStore, end: HoldEnd, now: () => number) {
    this.store = store;
    this.end = end;
    this.now = now;
  }

  /** Runs `task` with no end of a hold at the same time: a write of the hold and of its row. */
  async locked<T>(task: () => Promise<T>): Promise<T> {
    return await locked(this.lock, task);
  }

  /** The hold now, or null. */
  async read(): Promise<HoldState | null | undefined> {
    return await this.store.read();
  }

  /** Writes the hold with its alarm. Call it before the write of the row. */
  async set(hold: HoldState): Promise<void> {
    await this.store.write(hold);
  }

  /** Deletes the hold and the alarm: its job ended. */
  async clear(): Promise<void> {
    await this.store.clear();
  }

  /** Runs `work`, the run of the job in this instance. While it runs, the alarm keeps the hold
   * until its deadline. When `work` throws, the next alarm ends the hold. */
  async run<T>(work: () => Promise<T>): Promise<T> {
    this.running = true;
    this.endedLive = false;
    using busy = {
      [Symbol.dispose]: () => {
        this.running = false;
      },
    };
    return await work();
  }

  /** Whether the alarm ended the hold of the run in this instance (its deadline passed): the run
   * must not start a Container. */
  ended(): boolean {
    return this.endedLive;
  }

  /** Ends a hold that a run left (a publish that stopped), before a new run of this instance. */
  async endLeft(): Promise<void> {
    await locked(this.lock, async () => {
      const hold = await this.store.read();
      if (hold != null) await this.endHold(hold, "run stopped");
    });
  }

  /** The alarm of the Job. It sets the next alarm first, so an end that throws leaves an alarm. */
  async alarm(): Promise<void> {
    await this.store.wake();
    await locked(this.lock, async () => {
      const hold = await this.store.read();
      if (hold == null) {
        await this.store.clear();
        return;
      }
      const late = this.now() > hold.until;
      if (!late && (this.running || !hold.taken)) return;
      if (this.running) this.endedLive = true;
      await this.endHold(hold, late ? "deadline" : "run stopped");
    });
  }

  private async endHold(hold: HoldState, cause: HoldCause): Promise<void> {
    if (hold.job !== "") await this.end.stopJob(hold.job, cause);
    await this.end.free();
    await this.store.clear();
  }
}
