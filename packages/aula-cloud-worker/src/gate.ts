// The gate of the jobs that run at once in an install (`buildsAtOnce`). Each job asks the one
// Durable Object `BuildGate` for a slot, keyed by its job id, before it starts its Container and
// releases it when the job ends. A job that finds no free slot waits in FIFO order for the next
// release: there is no other queue and no retry of a refused job.

import { DurableObject } from "cloudflare:workers";

import { type Env, settings } from "./env.ts";
import { Slots } from "./slots.ts";

const ACTIVE_KEY = "active";

/** The one Durable Object that limits how many builds run at once in an install. */
export class BuildGate extends DurableObject<Env> {
  private slots: Slots | null | undefined = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    void ctx.blockConcurrencyWhile(async () => {
      const active = (await ctx.storage.get<string[]>(ACTIVE_KEY)) ?? [];
      this.slots = new Slots(settings(env).limits.buildsAtOnce, active);
    });
  }

  private gate(): Slots {
    if (this.slots == null) throw new Error("the build gate was not ready");
    return this.slots;
  }

  /** Waits for a slot for the build `key`. */
  async acquire(key: string): Promise<void> {
    const slots = this.gate();
    await slots.acquire(key);
    await this.ctx.storage.put(ACTIVE_KEY, slots.activeKeys());
  }

  /** Releases the slot of the build `key`. */
  async release(key: string): Promise<void> {
    const slots = this.gate();
    slots.release(key);
    await this.ctx.storage.put(ACTIVE_KEY, slots.activeKeys());
  }
}
