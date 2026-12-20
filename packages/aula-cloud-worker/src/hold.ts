// The hold of a slot of the build gate by one Job Durable Object. The slot keys of `BuildGate`
// stay in its storage across a restart, so a job whose Durable Object stops in its run (a deploy,
// a crash, `wrangler dev` stopped) would keep its slot forever. While a run holds or waits for a
// slot, the storage of the Job keeps a hold with its job, and an alarm wakes the Job each minute.
// An alarm in the instance that runs the job sets the next alarm. An alarm in a new instance (the
// run stopped with its instance) or after a run that threw ends the hold: its job stops, and its
// Container stops and its slot is free. No I/O here: the Job gives its storage and the end.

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

/** The hold in the storage of a Job Durable Object, which outlives its instance. */
export interface HoldStore {
  /** The job of the hold: a job id, "" before the job of a publish exists, or null when there
   * is no hold. */
  read(): Promise<string | null | undefined>;
  write(job: string): Promise<void>;
  /** Deletes the hold and the alarm. */
  clear(): Promise<void>;
  /** Sets the alarm in one minute. */
  wake(): Promise<void>;
}

/** What ends the hold of a run that stopped. */
export interface HoldEnd {
  /** Ends the job `job` as stopped when it still waits or runs. */
  stopJob(job: string): Promise<void>;
  /** Stops the Container of the Job and releases its slot (or its place in the queue). */
  free(): Promise<void>;
}

/** The hold of the slot of one Job Durable Object instance. */
export class Hold {
  private readonly store: HoldStore;
  private readonly end: HoldEnd;
  private readonly lock: Lock = { tail: Promise.resolve() };
  private running = false;

  constructor(store: HoldStore, end: HoldEnd) {
    this.store = store;
    this.end = end;
  }

  /** Runs `work`, which takes and releases the slot, with a hold of the job `job` (null for a
   * publish, until `setJob`). A hold that a stopped run left ends first. The hold ends when `work`
   * returns; when it throws, the next alarm ends it. */
  async run<T>(job: string | null | undefined, work: () => Promise<T>): Promise<T> {
    return await locked(this.lock, async () => {
      this.running = true;
      using busy = {
        [Symbol.dispose]: () => {
          this.running = false;
        },
      };
      await this.endHold();
      await this.store.write(job ?? "");
      await this.store.wake();
      const result = await work();
      await this.store.clear();
      return result;
    });
  }

  /** The job of the hold now: the build job that a publish made. */
  async setJob(job: string): Promise<void> {
    await this.store.write(job);
  }

  /** The alarm of the Job: a run in this instance keeps its hold; a hold with no run ends. */
  async alarm(): Promise<void> {
    if (this.running) {
      await this.store.wake();
      return;
    }
    await locked(this.lock, () => this.endHold());
  }

  private async endHold(): Promise<void> {
    const job = await this.store.read();
    if (job == null) return;
    if (job !== "") await this.end.stopJob(job);
    await this.end.free();
    await this.store.clear();
  }
}
