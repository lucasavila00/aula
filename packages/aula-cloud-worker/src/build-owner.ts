// The owner of one build (ADR 39): the Durable Object `Builder` whose name is the build id writes the row
// of its build, with its hold (hold.ts) first. The states are `accepted` → `queued` → `running` →
// `passed`, `failed`, `refused` or `stopped`, and each state that is not ended has a deadline:
//
// | State      | Deadline   | Next                                                             |
// | ---------- | ---------- | ---------------------------------------------------------------- |
// | `accepted` | 2 minutes  | `queued` (a run took it) or `refused` (`buildsPerPersonPerHour`) |
// | `queued`   | 60 minutes | `running` (the gate gave a slot)                                 |
// | `running`  | 60 minutes | `passed`, `failed` or `stopped`                                  |
//
// The alarm of the Builder writes `stopped` at the deadline, or when a run took the build and stopped
// with its instance. The result goes to R2 first (written one time), then the row follows it: an
// end that finds a result in R2 ends the row with that result. A late call (a second push event, a
// late step of a run, a late alarm) does nothing: each write of a state is guarded by its state.
// No Workers API here: the Durable Object gives its storage, D1, R2, the gate and the Container.

import type { Capabilities } from "@beff/diy";

import { type BindingsCapability, type WallClockCapability, isoTime, parseTime } from "./capabilities.ts";
import { settings } from "./env.ts";
import { Hold, type HoldCause, type HoldStore } from "./hold.ts";
import { buildLimitReachedMessage, clockOf, HOUR_MS } from "./limits.ts";
import {
  acceptBuild,
  buildEnded,
  buildIdOf,
  buildIsActive,
  buildOf,
  buildRunning,
  buildsSince,
  queueBuild,
  type BuildInput,
  type BuildRecord,
} from "./records.ts";
import type { BuildResult } from "./results.ts";

/** The deadline of `accepted`: the push event or the run comes in this time. */
export const ACCEPTED_MS = 2 * 60_000;
/** The deadline of `queued`: the wait for a slot of `buildsAtOnce`. */
export const QUEUED_MS = 60 * 60_000;
/** The deadline of `running`: the site and its audio. */
export const RUNNING_MS = 60 * 60_000;

/** What one Builder needs. */
export interface BuilderParts {
  /** The name of the Durable Object: the build id. */
  readonly name: string;
  /** The results of the builds in R2 (results.ts): the first write wins. */
  readonly results: {
    read(id: string): Promise<BuildResult | null | undefined>;
    write(id: string, result: BuildResult): Promise<BuildResult>;
  };
  /** The gate of `buildsAtOnce` (gate.ts). */
  readonly gate: {
    /** Waits for a slot: true when the key has one, false when it left the queue. */
    acquire(key: string): Promise<boolean>;
    release(key: string): Promise<void>;
  };
  readonly store: HoldStore;
  /** Stops the Container of the Builder, when it has one. */
  readonly stopContainer: () => Promise<void>;
}

/** The error of a build that the alarm stopped, by its state and the cause. */
function stoppedError(state: BuildRecord["state"], cause: HoldCause): string {
  if (cause === "run stopped") {
    return "the build stopped before it ended: the Worker or its Container stopped (for example in a deploy). Retry the build.";
  }
  if (state === "accepted") return "the build did not start: no push event came in 2 minutes. Retry the build.";
  if (state === "queued") {
    return "the build did not start: it waited 60 minutes for a free slot (buildsAtOnce). Retry the build.";
  }
  return "the build stopped: it ran for more than 60 minutes. Retry the build.";
}

/** The owner of the build of one Builder Durable Object. */
export interface BuildOwner {
  readonly hold: Hold;
  /** Makes the build `n` of a commit `accepted`, with a hold of 2 minutes: `n` is 1 for a push or its push
   * event, or the next number for a Retry. It does nothing when this Builder has a hold, when the row
   * exists or when a build of the commit is not ended. Answers whether it made the build. */
  accept(input: BuildInput, n: number, createdAt: string): Promise<boolean>;
  /** Runs the `accepted` build: `queued` (or `refused` over `buildsPerPersonPerHour`), then `running`
   * when the gate gives a slot, then `work` and its end. A build in another state does nothing. */
  run(work: (row: BuildRecord) => Promise<BuildResult>): Promise<void>;
}

/** The owner of the build of the Builder `parts.name`. */
export function buildOwner(
  capabilities: Capabilities<WallClockCapability | BindingsCapability>,
  parts: BuilderParts,
): BuildOwner {
  const now = capabilities.clock.wall;
  const id = parts.name;
  const perHour = settings(capabilities.bindings).limits.buildsPerPersonPerHour;

  /** Writes the result, then ends the row with the result that R2 has. */
  const end = async (result: BuildResult): Promise<void> => {
    await buildEnded(capabilities, id, await parts.results.write(id, result));
  };

  const hold = new Hold(
    parts.store,
    {
      stopBuild: async (cause) => {
        const row = await buildOf(capabilities, id);
        if (row == null || !buildIsActive(row)) return;
        await end({ state: "stopped", errors: stoppedError(row.state, cause), steps: [] });
      },
      free: async () => {
        await parts.stopContainer();
        await parts.gate.release(id);
      },
    },
    now,
  );

  /** Writes the hold of a run with the deadline `until`, then the row (`write`). Answers whether
   * the row changed. */
  const step = async (until: number, write: () => Promise<boolean>): Promise<boolean> =>
    await hold.locked(async () => {
      await hold.set({ until, taken: true });
      return await write();
    });

  /** `accepted` → `refused`: the person reached `buildsPerPersonPerHour`. */
  const refuse = async (row: BuildRecord, person: string, since: string): Promise<void> => {
    if ((await buildOf(capabilities, id))?.state !== "accepted") return;
    const stats = await buildsSince(capabilities, person, since, id);
    const oldest = stats.oldest == null ? Number.NaN : parseTime(stats.oldest);
    const after = clockOf((Number.isNaN(oldest) ? now() : oldest) + HOUR_MS);
    const errors = buildLimitReachedMessage({ limit: perHour, email: person, commit: row.commit, after });
    await end({ state: "refused", errors, steps: [] });
    console.log(
      JSON.stringify({
        message: "aula-cloud build refused",
        repository: row.repository,
        commit: row.commit,
        pushedBy: person,
      }),
    );
  };

  return {
    hold,
    accept: async (input, n, createdAt) => {
      const made = buildIdOf(input, n);
      if (made !== id) throw new Error(`the build ${made} runs in the Durable Object of its id, not in ${id}`);
      return await hold.locked(async () => {
        if ((await hold.read()) != null) return false;
        await hold.set({ until: now() + ACCEPTED_MS, taken: false });
        const accepted = await acceptBuild(capabilities, input, n, createdAt);
        if (!accepted) await hold.clear();
        return accepted;
      });
    },
    run: async (work) => {
      const row = await buildOf(capabilities, id);
      if (row?.state !== "accepted") return;
      await hold.run(async () => {
        const at = now();
        const since = isoTime(at - HOUR_MS);
        const person = row.pushed_by == null || row.pushed_by === "" ? null : row.pushed_by;
        const window = person == null ? null : { pushedBy: person, since, perHour };
        const queued = await step(at + QUEUED_MS, () => queueBuild(capabilities, id, isoTime(at), window));
        if (!queued) {
          if (person != null) await refuse(row, person, since);
          await hold.clear();
          return;
        }
        if (!(await parts.gate.acquire(id))) return;
        if (await step(now() + RUNNING_MS, () => buildRunning(capabilities, id))) await end(await work(row));
        // The build is ended: its row, its links and its slot are final before its Container stops.
        await parts.gate.release(id);
        await parts.stopContainer();
        await hold.clear();
      });
    },
  };
}
