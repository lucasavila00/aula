// The gate of the pipelines that run at once in an install (`buildsAtOnce`). Each pipeline asks the one
// Durable Object `BuildGate` for a slot, keyed by its pipeline id, before it starts its Container and
// releases it when the pipeline ends. A pipeline that finds no free slot waits in FIFO order for the next
// release: there is no other queue and no retry of a refused pipeline. A pipeline that stopped while it
// waits leaves the queue with no slot.

import { DurableObject } from "cloudflare:workers";

import { create } from "./capabilities.ts";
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
      this.slots = new Slots(settings(create(env).bindings).limits.buildsAtOnce, active);
    });
  }

  private gate(): Slots {
    if (this.slots == null) throw new Error("the build gate was not ready");
    return this.slots;
  }

  /** Waits for a slot for the build `key`: true when it has one, false when it left the queue
   * (its pipeline stopped). */
  async acquire(key: string): Promise<boolean> {
    const slots = this.gate();
    const slot = await slots.acquire(key);
    await this.ctx.storage.put(ACTIVE_KEY, slots.activeKeys());
    return slot;
  }

  /** Releases the slot of the build `key`. */
  async release(key: string): Promise<void> {
    const slots = this.gate();
    slots.release(key);
    await this.ctx.storage.put(ACTIVE_KEY, slots.activeKeys());
  }
}
