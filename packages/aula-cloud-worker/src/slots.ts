// The free slots and waiting keys of a gate (`buildsAtOnce`). No I/O: the Durable Object
// `BuildGate` stores the active keys and gives each caller its promise.

/** One build that waits for a slot. */
interface Waiter {
  readonly key: string;
  readonly promise: Promise<boolean>;
  readonly resolve: (slot: boolean) => void;
}

/** The builds that hold a slot and the builds that wait for one, in FIFO order. */
export class Slots {
  private readonly limit: number;
  private readonly active: Set<string>;
  private readonly waiting: Waiter[] = [];

  constructor(limit: number, active: readonly string[]) {
    this.limit = limit;
    this.active = new Set(active);
  }

  /** The keys of the builds that hold a slot now. */
  activeKeys(): string[] {
    return [...this.active];
  }

  /** Takes a slot for `key`, or waits for a release: true when `key` has a slot, false when it
   * left the queue with no slot (`release` of a key that waits). A key that already holds a slot
   * or already waits gets its existing place. */
  async acquire(key: string): Promise<boolean> {
    if (this.active.has(key)) return true;
    const waiting = this.waiting.find((one) => one.key === key);
    if (waiting != null) return waiting.promise;
    if (this.active.size < this.limit) {
      this.active.add(key);
      return true;
    }
    const { promise, resolve } = Promise.withResolvers<boolean>();
    this.waiting.push({ key, promise, resolve });
    return promise;
  }

  /** Releases the slot of `key`, and gives it to the first waiting build. A key that still waits
   * leaves the queue: its pipeline stopped, and its `acquire` gives false. Releasing a key that holds
   * no slot and does not wait does nothing. */
  release(key: string): void {
    const waiting = this.waiting.findIndex((one) => one.key === key);
    if (waiting !== -1) this.waiting.splice(waiting, 1)[0]?.resolve(false);
    if (!this.active.delete(key)) return;
    while (this.active.size < this.limit) {
      const next = this.waiting.shift();
      if (next == null) return;
      if (this.active.has(next.key)) {
        next.resolve(true);
        continue;
      }
      this.active.add(next.key);
      next.resolve(true);
    }
  }
}
