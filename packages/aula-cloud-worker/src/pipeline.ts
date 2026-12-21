// The owner of one pipeline (ADR 39): the Durable Object `Pipeline` whose name is the pipeline id writes the row
// of its pipeline, with its hold (hold.ts) first. The states are `accepted` → `queued` → `running` →
// `passed`, `failed`, `refused` or `stopped`, and each state that is not ended has a deadline:
//
// | State      | Deadline   | Next                                                          |
// | ---------- | ---------- | ------------------------------------------------------------- |
// | `accepted` | 2 minutes  | `queued` (a run took it) or `refused` (`buildsPerPersonPerHour`) |
// | `queued`   | 60 minutes | `running` (the gate gave a slot)                              |
// | `running`  | 60 minutes | `passed`, `failed` or `stopped`                               |
//
// The alarm of the Pipeline writes `stopped` at the deadline, or when a run took the pipeline and stopped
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
  acceptPipeline,
  beginStage,
  endStage,
  stagesOf,
  type Stage,
  buildsSince,
  pipelineEnded,
  pipelineIdOf,
  pipelineIsActive,
  pipelineOf,
  pipelineRunning,
  queuePipeline,
  type PipelineRecord,
  type PipelineStart,
} from "./records.ts";

/** The deadline of `accepted`: the push event or the run comes in this time. */
export const ACCEPTED_MS = 2 * 60_000;
/** The deadline of `queued`: the wait for a slot of `buildsAtOnce`. */
export const QUEUED_MS = 60 * 60_000;
/** The deadline of `running`: `aula site` may take 2 × 15 minutes, with `npm ci` and the store. */
export const RUNNING_MS = 60 * 60_000;

/** The results of the pipelines in R2, each written one time (ADR 33). */
export interface Results {
  snapshot(pipeline: string): Promise<string | null | undefined>;
  read(pipeline: string): Promise<Built | null | undefined>;
  /** Writes the result of `pipeline` (and on a pass its snapshot) when R2 has none, and gives the result
   * that R2 has after the write: the first write wins. */
  write(pipeline: string, built: Built, snapshot: string | null | undefined): Promise<Built>;
}

/** The gate of `buildsAtOnce` (gate.ts). */
interface Gate {
  /** Waits for a slot: true when the key has one, false when it left the queue. */
  acquire(key: string): Promise<boolean>;
  release(key: string): Promise<void>;
}

/** What the run of a pipeline gives: its result, the step that failed, and its snapshot on a pass. */
export interface Ran {
  readonly built: Built;
  readonly step: string | null | undefined;
  readonly snapshot?: string | null | undefined;
}

/** What one Pipeline needs. */
export interface PipelineParts {
  /** The name of the Durable Object: the pipeline id (or the name of the merge of a publish). */
  readonly name: string;
  readonly results: Results;
  readonly gate: Gate;
  readonly store: HoldStore;
  /** Stops the Container of the Pipeline, when it has one. */
  readonly stopContainer: () => Promise<void>;
}

/** The error of a pipeline that the alarm stopped, by its state and the cause. */
function stoppedError(state: PipelineRecord["state"], cause: HoldCause): string {
  if (cause === "run stopped") {
    return "the build stopped before it ended: the Worker or its Container stopped (for example in a deploy). Retry the pipeline.";
  }
  if (state === "accepted") return "the build did not start: no push event came in 2 minutes. Retry the pipeline.";
  if (state === "queued") {
    return "the build did not start: it waited 60 minutes for a free slot (buildsAtOnce). Retry the pipeline.";
  }
  return "the build stopped: it ran for more than 60 minutes. Retry the pipeline.";
}

/** The owner of the pipeline of one Pipeline Durable Object. */
type Narrate = (site: Extract<Built, { stage: "site" }>) => Promise<Built>;
export interface PipelineOwner {
  readonly hold: Hold;
  /** The first pipeline of a commit (`n` = 1), from the push or its push event: `accepted`, with a hold
   * of 2 minutes. When the commit has a pipeline, or this Pipeline has a hold, it does nothing. */
  accept(input: PipelineStart, createdAt: string): Promise<void>;
  /** The pipeline `n` of a Retry: `accepted` when the newest pipeline of the input is ended and no row has
   * this `n`. Answers whether it made the pipeline; the caller then runs it. */
  start(input: PipelineStart, n: number): Promise<boolean>;
  /** Runs the `accepted` pipeline: `queued` (or `refused` over `buildsPerPersonPerHour`), then `running`
   * when the gate gives a slot, then `work` and its end. A pipeline in another state does nothing. */
  run(work: (row: PipelineRecord) => Promise<Ran>, narrate: Narrate, copy?: string | null | undefined): Promise<void>;
  finish(id: string, site: Ran, narrate: Narrate): Promise<Built>;
}

/** The owner of the pipeline of the Pipeline `parts.name`. */
export function pipelineOwner(
  capabilities: Capabilities<WallClockCapability | BindingsCapability>,
  parts: PipelineParts,
): PipelineOwner {
  const now = capabilities.clock.wall;
  const id = parts.name;
  const perHour = settings(capabilities.bindings).limits.buildsPerPersonPerHour;

  /** Ends the pipeline `pipeline` when it is not ended: with its result when R2 has one, else `stopped`. */
  const stopPipeline = async (pipeline: string, cause: HoldCause): Promise<void> => {
    const row = await pipelineOf(capabilities, pipeline);
    if (row == null || !pipelineIsActive(row)) return;
    const active = (await stagesOf(capabilities, pipeline)).find((stage) => stage.state === "running");
    const stopped: Built = { errors: stoppedError(row.state, cause), state: "stopped" };
    let outcome = await parts.results.read(pipeline);
    if (active != null) {
      const stored = await parts.results.write(pipeline + "/" + active.name, stopped, null);
      await endStage(capabilities, pipeline, active.name, stored);
      if (active.name === "narration" || "errors" in stored) outcome = stored;
    }
    const last = (await stagesOf(capabilities, pipeline)).find((stage) => stage.name === "narration");
    if (last?.state === "passed") outcome = await parts.results.read(pipeline + "/narration");
    let snapshot: string | null | undefined;
    if (outcome != null && !("errors" in outcome)) {
      snapshot = (await parts.results.snapshot(pipeline)) ?? (await parts.results.snapshot(pipeline + "/site"));
      if (snapshot == null) {
        const missing = { state: "stopped", errors: "the site snapshot is missing: retry from site" } as const;
        await parts.results.write(pipeline, missing, null);
        await pipelineEnded(capabilities, pipeline, missing, "site");
        return;
      }
    }
    const built = await parts.results.write(pipeline, outcome ?? stopped, snapshot);
    await pipelineEnded(capabilities, pipeline, built, active?.name ?? row.step);
  };

  const hold = new Hold(
    parts.store,
    {
      stopPipeline,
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
      await hold.set({ pipeline: id, until, taken: true });
      return await write();
    });

  const check = (input: PipelineStart, n: number): void => {
    const made = pipelineIdOf(input, n);
    if (made !== id) throw new Error(`the pipeline ${made} runs in the Durable Object of its id, not in ${id}`);
  };

  /** `accepted` → `refused`: the person reached `buildsPerPersonPerHour`. */
  const refuse = async (row: PipelineRecord, person: string, since: string): Promise<void> => {
    const current = await pipelineOf(capabilities, row.id);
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
    await pipelineEnded(capabilities, row.id, built, null);
    console.log(
      JSON.stringify({
        message: "aula-cloud build refused",
        repository: row.repository,
        commit: row.commit,
        pushedBy: person,
      }),
    );
  };

  const save = async (key: string, name: Stage, ran: Ran): Promise<Built> => {
    const stored = await parts.results.write(key + "/" + name, ran.built, ran.snapshot);
    await endStage(capabilities, key, name, stored);
    return stored;
  };

  const finish: PipelineOwner["finish"] = async (key, site, narrate) => {
    const first = await save(key, "site", site);
    let result: Built = first;
    let failed: Stage = "site";
    if (!("errors" in first)) {
      if (first.stage !== "site") throw new Error("expected a site result");
      const ready = await hold.locked(async () => {
        if (hold.ended()) return false;
        await hold.set({ pipeline: key, until: now() + RUNNING_MS, taken: true });
        return await beginStage(capabilities, key, "narration", null);
      });
      if (ready) {
        failed = "narration";
        const built = await narrate(first);
        result = await save(key, "narration", { built, step: "narration" });
      } else {
        const stopped = await parts.results.read(key);
        if (stopped == null) throw new Error("the narration step could not start");
        return stopped;
      }
    }
    const published = await parts.results.write(key, result, site.snapshot);
    await pipelineEnded(capabilities, key, published, failed);
    return published;
  };

  return {
    hold,
    accept: async (input, createdAt) => {
      check(input, 1);
      await hold.locked(async () => {
        if ((await hold.read()) != null) return;
        if ((await pipelineOf(capabilities, id)) != null) return;
        await hold.set({ pipeline: id, until: now() + ACCEPTED_MS, taken: false });
        if (!(await acceptPipeline(capabilities, input, 1, createdAt))) await hold.clear();
      });
    },
    start: async (input, n) => {
      check(input, n);
      return await hold.locked(async () => {
        if ((await hold.read()) != null) return false;
        await hold.set({ pipeline: id, until: now() + ACCEPTED_MS, taken: false });
        const made = await acceptPipeline(capabilities, input, n, isoTime(now()));
        if (!made) await hold.clear();
        return made;
      });
    },
    finish,
    run: async (work, narrate, copy) => {
      const row = await pipelineOf(capabilities, id);
      if (row?.state !== "accepted") return;
      await hold.run(async () => {
        const at = now();
        const since = isoTime(at - HOUR_MS);
        const person = row.pushed_by == null || row.pushed_by === "" ? null : row.pushed_by;
        const window = person == null ? null : { pushedBy: person, since, perHour };
        const queued = await step(at + QUEUED_MS, () => queuePipeline(capabilities, id, isoTime(at), window));
        if (!queued) {
          if (person != null) await refuse(row, person, since);
          await hold.clear();
          return;
        }
        if (!(await parts.gate.acquire(id))) return;
        const running = await step(now() + RUNNING_MS, () => pipelineRunning(capabilities, id));
        if (!running) {
          await parts.gate.release(id);
          await hold.clear();
          return;
        }
        if (await beginStage(capabilities, id, "site", copy)) {
          const ran = await work(row);
          await finish(id, ran, narrate);
        }
        await parts.gate.release(id);
        await hold.clear();
      });
    },
  };
}
