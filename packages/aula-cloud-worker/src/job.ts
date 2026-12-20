// The owner of one job (ADR 39): the Durable Object `Job` whose name is the job id writes the row
// of its job, with its hold (hold.ts) first. The states are `accepted` → `queued` → `running` →
// `passed`, `failed`, `refused` or `stopped`, and each state that is not ended has a deadline:
//
// | State      | Deadline   | Next                                                          |
// | ---------- | ---------- | ------------------------------------------------------------- |
// | `accepted` | 2 minutes  | `queued` (a run took it) or `refused` (`buildsPerPersonPerHour`) |
// | `queued`   | 60 minutes | `running` (the gate gave a slot)                              |
// | `running`  | 60 minutes | `passed`, `failed` or `stopped`                               |
//
// The alarm of the Job writes `stopped` at the deadline, or when a run took the job and stopped
// with its instance. The result goes to R2 first (written one time), then the row follows it: an
// end that finds a result in R2 ends the row with that result. A late call (a second push event, a
// late step of a run, a late alarm) does nothing: each write of a state is guarded by its state.
// No Workers API here: the Durable Object gives its storage, D1, R2, the gate and the Container.

import type { Capabilities } from "@beff/diy";

import type { Built } from "./build.ts";
import { type BindingsCapability, type WallClockCapability, isoTime, parseTime } from "./capabilities.ts";
import { settings } from "./env.ts";
import { Hold, type HoldCause, type HoldStore } from "./hold.ts";
import { buildLimitReachedMessage, clockOf, HOUR_MS } from "./limits.ts";
import {
  acceptJob,
  buildsSince,
  jobEnded,
  jobIdOf,
  jobIsActive,
  jobOf,
  jobRunning,
  queueJob,
  type JobRecord,
  type JobStart,
} from "./records.ts";

/** The deadline of `accepted`: the push event or the run comes in this time. */
export const ACCEPTED_MS = 2 * 60_000;
/** The deadline of `queued`: the wait for a slot of `buildsAtOnce`. */
export const QUEUED_MS = 60 * 60_000;
/** The deadline of `running`: `aula site` may take 2 × 15 minutes, with `npm ci` and the store. */
export const RUNNING_MS = 60 * 60_000;

/** The results of the jobs in R2, each written one time (ADR 33). */
export interface Results {
  read(job: string): Promise<Built | null | undefined>;
  /** Writes the result of `job` (and on a pass its snapshot) when R2 has none, and gives the result
   * that R2 has after the write: the first write wins. */
  write(job: string, built: Built, snapshot: string | null | undefined): Promise<Built>;
}

/** The gate of `buildsAtOnce` (gate.ts). */
interface Gate {
  /** Waits for a slot: true when the key has one, false when it left the queue. */
  acquire(key: string): Promise<boolean>;
  release(key: string): Promise<void>;
}

/** What the run of a job gives: its result, the step that failed, and its snapshot on a pass. */
export interface Ran {
  readonly built: Built;
  readonly step: string | null | undefined;
  readonly snapshot?: string | null | undefined;
}

/** What one Job needs. */
export interface JobParts {
  /** The name of the Durable Object: the job id (or the name of the merge of a publish). */
  readonly name: string;
  readonly results: Results;
  readonly gate: Gate;
  readonly store: HoldStore;
  /** Stops the Container of the Job, when it has one. */
  readonly stopContainer: () => Promise<void>;
}

/** The error of a job that the alarm stopped, by its state and the cause. */
function stoppedError(state: JobRecord["state"], cause: HoldCause): string {
  if (cause === "run stopped") {
    return "the build stopped before it ended: the Worker or its Container stopped (for example in a deploy). Retry the job.";
  }
  if (state === "accepted") return "the build did not start: no push event came in 2 minutes. Retry the job.";
  if (state === "queued") {
    return "the build did not start: it waited 60 minutes for a free slot (buildsAtOnce). Retry the job.";
  }
  return "the build stopped: it ran for more than 60 minutes. Retry the job.";
}

/** The owner of the job of one Job Durable Object. */
export interface JobOwner {
  readonly hold: Hold;
  /** The first job of a commit (`n` = 1), from the push or its push event: `accepted`, with a hold
   * of 2 minutes. When the commit has a job, or this Job has a hold, it does nothing. */
  accept(input: JobStart, createdAt: string): Promise<void>;
  /** The job `n` of a Retry: `accepted` when the newest job of the input is ended and no row has
   * this `n`. Answers whether it made the job; the caller then runs it. */
  start(input: JobStart, n: number): Promise<boolean>;
  /** Runs the `accepted` job: `queued` (or `refused` over `buildsPerPersonPerHour`), then `running`
   * when the gate gives a slot, then `work` and its end. A job in another state does nothing. */
  run(work: (row: JobRecord) => Promise<Ran>): Promise<void>;
}

/** The owner of the job of the Job `parts.name`. */
export function jobOwner(
  capabilities: Capabilities<WallClockCapability | BindingsCapability>,
  parts: JobParts,
): JobOwner {
  const now = capabilities.clock.wall;
  const id = parts.name;
  const perHour = settings(capabilities.bindings).limits.buildsPerPersonPerHour;

  /** Ends the job `job` when it is not ended: with its result when R2 has one, else `stopped`. */
  const stopJob = async (job: string, cause: HoldCause): Promise<void> => {
    const row = await jobOf(capabilities, job);
    if (row == null || !jobIsActive(row)) return;
    const built =
      (await parts.results.read(job)) ??
      (await parts.results.write(job, { errors: stoppedError(row.state, cause), state: "stopped" }, null));
    await jobEnded(capabilities, job, built, row.step);
  };

  const hold = new Hold(
    parts.store,
    {
      stopJob,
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
      await hold.set({ job: id, until, taken: true });
      return await write();
    });

  const check = (input: JobStart, n: number): void => {
    const made = jobIdOf(input, n);
    if (made !== id) throw new Error(`the job ${made} runs in the Durable Object of its id, not in ${id}`);
  };

  /** `accepted` → `refused`: the person reached `buildsPerPersonPerHour`. */
  const refuse = async (row: JobRecord, person: string, since: string): Promise<void> => {
    const current = await jobOf(capabilities, row.id);
    if (current?.state !== "accepted") return;
    const stats = await buildsSince(capabilities, person, since, row.id);
    const oldest = stats.oldest == null ? Number.NaN : parseTime(stats.oldest);
    const after = clockOf((Number.isNaN(oldest) ? now() : oldest) + HOUR_MS);
    const message = buildLimitReachedMessage({
      limit: perHour,
      email: person,
      commit: row.commit,
      after,
    });
    const built = await parts.results.write(row.id, { errors: message, state: "refused" }, null);
    await jobEnded(capabilities, row.id, built, null);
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
    accept: async (input, createdAt) => {
      check(input, 1);
      await hold.locked(async () => {
        if ((await hold.read()) != null) return;
        if ((await jobOf(capabilities, id)) != null) return;
        await hold.set({ job: id, until: now() + ACCEPTED_MS, taken: false });
        if (!(await acceptJob(capabilities, input, 1, createdAt))) await hold.clear();
      });
    },
    start: async (input, n) => {
      check(input, n);
      return await hold.locked(async () => {
        if ((await hold.read()) != null) return false;
        await hold.set({ job: id, until: now() + ACCEPTED_MS, taken: false });
        const made = await acceptJob(capabilities, input, n, isoTime(now()));
        if (!made) await hold.clear();
        return made;
      });
    },
    run: async (work) => {
      const row = await jobOf(capabilities, id);
      if (row?.state !== "accepted") return;
      await hold.run(async () => {
        const at = now();
        const since = isoTime(at - HOUR_MS);
        const person = row.pushed_by == null || row.pushed_by === "" ? null : row.pushed_by;
        const window = person == null ? null : { pushedBy: person, since, perHour };
        const queued = await step(at + QUEUED_MS, () => queueJob(capabilities, id, isoTime(at), window));
        if (!queued) {
          if (person != null) await refuse(row, person, since);
          await hold.clear();
          return;
        }
        if (!(await parts.gate.acquire(id))) return;
        const running = await step(now() + RUNNING_MS, () => jobRunning(capabilities, id));
        if (!running) {
          await parts.gate.release(id);
          await hold.clear();
          return;
        }
        const ran = await work(row);
        const built = await parts.results.write(id, ran.built, ran.snapshot);
        await jobEnded(capabilities, id, built, ran.step);
        await parts.gate.release(id);
        await hold.clear();
      });
    },
  };
}
