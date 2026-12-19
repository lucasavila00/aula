// The free slots and waiting keys of a gate (`buildsAtOnce`). No I/O: the Durable Object
// `BuildGate` stores the active keys and gives each caller its promise.

/** One build that waits for a slot. */
interface Waiter {
  readonly key: string;
  readonly promise: Promise<void>;
  readonly resolve: () => void;
}

/** The builds that hold a slot and the builds that wait for one, in FIFO order. */
export class Slots {
  private readonly limit: number;
  private readonly active: Set<string>;
  private readonly waiting: Waiter[] = [];

  constructor(limit: number, active: readonly string[]) {
    if (!Number.isSafeInteger(limit) || limit < 1) throw new Error("the number of builds at once must be 1 or more");
    this.limit = limit;
    this.active = new Set(active);
  }

  /** The keys of the builds that hold a slot now. */
  activeKeys(): string[] {
    return [...this.active];
  }

  /** Takes a slot for `key`, or waits for a release. A key that already holds a slot or already
   * waits gets its existing place. */
  async acquire(key: string): Promise<void> {
    if (this.active.has(key)) return;
    const waiting = this.waiting.find((one) => one.key === key);
    if (waiting != null) return waiting.promise;
    if (this.active.size < this.limit) {
      this.active.add(key);
      return;
    }
    const { promise, resolve } = Promise.withResolvers<void>();
    this.waiting.push({ key, promise, resolve });
    return promise;
  }

  /** Releases the slot of `key`, and gives it to the first waiting build. Releasing a key that
   * holds no slot does nothing. */
  release(key: string): void {
    if (!this.active.delete(key)) return;
    while (this.active.size < this.limit) {
      const next = this.waiting.shift();
      if (next == null) return;
      if (this.active.has(next.key)) {
        next.resolve();
        continue;
      }
      this.active.add(next.key);
      next.resolve();
    }
  }
}
