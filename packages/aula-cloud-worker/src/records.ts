// The records of the pipelines and the archived repositories in D1: the lists, the pages and the top
// bar of a video page read them. The step files, the pipeline file and the snapshot of a pipeline stay in R2
// (`readPipeline` and `readSnapshot` of build.ts); no diff is stored. The history of a repository is
// main in git, not here (ADR 31; cache.ts). The Worker makes the table on first use (`tables`): an
// install has no schema step. Until aula v1 an install is disposable (ADR 27): a release changes
// the table in place.
//
// A pipeline row has the id `<project>@<commit>/<kind>/<n>`, where `n` counts from 1 for each input of
// the kind (kind, repository and commit). The newest pipeline that passed is the current pipeline of its
// input: its site is the link of the commit. A pipeline has one step row for each step of the plan of
// its kind (`PLANS` of pipeline-types.ts), inserted with it; its result files are in R2.
//
// The states of a pipeline (ADR 39): `accepted` → `queued` → `running` → `passed`, `failed`, `refused`
// or `stopped`. Only the Durable Object `Pipeline` of a pipeline writes its row (pipeline.ts), and each write of a
// state is one `UPDATE … WHERE id = ? AND state = <from>`: a write from another state changes no
// row, so an ended pipeline never changes. An archived repository row marks a repository as hidden and closed:
// its git repository and its sites stay, and deleting the row restores it.

import type { Capabilities } from "@beff/diy";
import { once, type RunStorageCapability } from "aula-engine/run-storage";
import { type BindingsCapability, type WallClockCapability, isoTime } from "./capabilities.ts";
import {
  type KindInputs,
  type PipelineFile,
  type PipelineKind,
  type PipelineRecord as PipelineData,
  plannedSteps,
  type StepName,
  type StepOutcome,
  type StepRecord,
} from "./pipeline-types.ts";

/** The states of a pipeline that is not ended, as SQL. */
const ACTIVE = "('accepted', 'queued', 'running')";

/** The input of a pipeline: its kind, its commit and who started it. */
export type PipelineStart = {
  readonly [K in PipelineKind]: KindInputs[K] & {
    readonly kind: K;
    /** The email of the person who pushed the commit, or null for a pipeline that no push started
     * (a publish). */
    readonly pushedBy?: string | null | undefined;
  };
}[PipelineKind];

/** An archived repository: who archived it, and when. */
export interface ArchivedRepository {
  readonly repository: string;
  readonly archived_by: string;
  readonly archived_at: string;
}

/** The lists return this many rows: the newest first. */
const PAGE = 50;

export type PipelineRecord = PipelineData & { readonly step: StepName | null | undefined };

const CURRENT_STEP = `(SELECT step FROM pipeline_steps WHERE pipeline = pipelines.id AND state IN ('running','failed','stopped') ORDER BY position DESC LIMIT 1) AS step`;
const PIPELINE_COLUMNS = `id, kind, repository, branch, "commit", n, state, site, error, pushed_by, created_at, queued_at, ended_at, copied_from`;

/** The first line of an error, as the list line of an older pipeline keeps it. */
const firstLine = (text: string): string => text.split("\n")[0] ?? "";

/** A value that SQL or a record stores as null when it is absent. */
const valueOrNull = <T>(value: T | null | undefined): T | null | undefined => (value == null ? null : value);

/** The tables and their indexes. */
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS pipelines (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    repository TEXT NOT NULL,
    branch TEXT NOT NULL,
    "commit" TEXT NOT NULL,
    n INTEGER NOT NULL,
    state TEXT NOT NULL,
    site TEXT,
    error TEXT,
    pushed_by TEXT,
    created_at TEXT NOT NULL,
    queued_at TEXT,
    ended_at TEXT,
    copied_from TEXT
  )`,
  // One row for each step of the plan of a pipeline (`PLANS` of pipeline-types.ts): the app inserts
  // them with the pipeline row. No SQL names a step.
  `CREATE TABLE IF NOT EXISTS pipeline_steps (
    pipeline TEXT NOT NULL REFERENCES pipelines(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    step TEXT NOT NULL,
    state TEXT NOT NULL,
    started_at TEXT,
    ended_at TEXT,
    error TEXT,
    copied_from TEXT,
    PRIMARY KEY (pipeline, step),
    UNIQUE (pipeline, position)
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS pipeline_steps_running ON pipeline_steps (pipeline) WHERE state = 'running'`,
  `CREATE UNIQUE INDEX IF NOT EXISTS pipelines_input_n ON pipelines (kind, repository, "commit", n)`,
  "CREATE INDEX IF NOT EXISTS pipelines_repository_created_at ON pipelines (repository, created_at)",
  "CREATE INDEX IF NOT EXISTS pipelines_pushed_by_queued_at ON pipelines (pushed_by, queued_at)",
  "CREATE INDEX IF NOT EXISTS pipelines_site ON pipelines (site)",
  `CREATE TABLE IF NOT EXISTS archived_repositories (
    repository TEXT PRIMARY KEY,
    archived_by TEXT NOT NULL,
    archived_at TEXT NOT NULL
  )`,
];

/** The databases of this isolate that have the tables. */
const made = new WeakSet<D1Database>();

/** `db`, after it has the tables: the first call of an isolate makes them if they are absent. */
async function tables(capabilities: Capabilities<BindingsCapability>): Promise<D1Database> {
  if (!made.has(capabilities.bindings.DB)) {
    await capabilities.bindings.DB.batch(SCHEMA.map((sql) => capabilities.bindings.DB.prepare(sql)));
    made.add(capabilities.bindings.DB);
  }
  return capabilities.bindings.DB;
}

/** How many build pipelines of `pushedBy` started (were queued) in the hour from `since`, and the time
 * of the oldest. `except` leaves out one pipeline (the pipeline that asks if it may start). */
export async function buildsSince(
  capabilities: Capabilities<BindingsCapability>,
  pushedBy: string,
  since: string,
  except: string,
): Promise<{ readonly count: number; readonly oldest: string | null | undefined }> {
  const row = await (
    await tables(capabilities)
  )
    .prepare(
      `SELECT COUNT(*) AS count, MIN(queued_at) AS oldest FROM pipelines
       WHERE kind = 'build' AND pushed_by = ? AND queued_at >= ? AND id <> ?`,
    )
    .bind(pushedBy, since, except)
    .first<{ readonly count: number; readonly oldest: string | null | undefined }>();
  return { count: row?.count ?? 0, oldest: row?.oldest };
}

/** Whether a pipeline is not ended: a new pipeline of its input may not start yet. */
export const pipelineIsActive = (row: Pick<PipelineRecord, "state">): boolean =>
  row.state === "accepted" || row.state === "queued" || row.state === "running";

/** The id of the pipeline `n` of an input. */
export const pipelineIdOf = (input: Pick<PipelineStart, "kind" | "repository" | "commit">, n: number): string =>
  `${input.repository}@${input.commit}/${input.kind}/${String(n)}`;

/** The insert of the step rows of the pipeline `id` of the kind `kind`, `waiting`, after its row. */
function insertSteps(database: D1Database, id: string, kind: PipelineKind): D1PreparedStatement[] {
  return plannedSteps(id, kind).map((row) =>
    database
      .prepare(
        `INSERT INTO pipeline_steps (pipeline, position, step, state)
         SELECT ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM pipelines WHERE id = ?)
         ON CONFLICT DO NOTHING`,
      )
      .bind(row.pipeline, row.position, row.step, row.state, id),
  );
}

/** Inserts the pipeline `n` of an input as `accepted`, with the step rows of its plan, only when `n`
 * is the next number of the input and no pipeline of the input is not ended: `n` = 1 for a commit with
 * no pipeline (a push), or one more than the newest, ended pipeline (a retry). Answers whether it
 * inserted the row. */
export async function acceptPipeline(
  capabilities: Capabilities<BindingsCapability>,
  input: PipelineStart,
  n: number,
  createdAt: string,
): Promise<boolean> {
  const database = await tables(capabilities);
  const id = pipelineIdOf(input, n);
  const [inserted] = await database.batch([
    database
      .prepare(
        `INSERT INTO pipelines (id, kind, repository, branch, "commit", n, state, pushed_by, created_at)
         SELECT ?, ?, ?, ?, ?, ?, 'accepted', ?, ?
         WHERE (SELECT COALESCE(MAX(n), 0) FROM pipelines
                WHERE kind = ? AND repository = ? AND "commit" = ?) = ?
           AND NOT EXISTS (SELECT 1 FROM pipelines
                WHERE kind = ? AND repository = ? AND "commit" = ? AND state IN ${ACTIVE})
         ON CONFLICT DO NOTHING`,
      )
      .bind(
        id,
        input.kind,
        input.repository,
        input.branch,
        input.commit,
        n,
        valueOrNull(input.pushedBy),
        createdAt,
        input.kind,
        input.repository,
        input.commit,
        n - 1,
        input.kind,
        input.repository,
        input.commit,
      ),
    ...insertSteps(database, id, input.kind),
  ]);
  return (inserted?.meta.changes ?? 0) > 0;
}

/** Copies the passed build of the draft to the squash commit. */
export async function newPublishPipeline(
  capabilities: Capabilities<BindingsCapability>,
  input: PipelineStart,
  at: string,
  end: { readonly site: string; readonly source: string },
): Promise<PipelineRecord> {
  const database = await tables(capabilities);
  const id = pipelineIdOf(input, 1);
  await database.batch([
    database
      .prepare(
        `INSERT INTO pipelines (id, kind, repository, branch, "commit", n, state, site, pushed_by, created_at, queued_at, ended_at, copied_from)
         VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        id,
        input.kind,
        input.repository,
        input.branch,
        input.commit,
        "passed",
        end.site,
        valueOrNull(input.pushedBy),
        at,
        at,
        at,
        end.source,
      ),
    ...insertSteps(database, id, input.kind),

    database
      .prepare(
        `UPDATE pipeline_steps SET state = 'passed', started_at = ?, ended_at = ?, copied_from = ?
               WHERE pipeline = ?`,
      )
      .bind(at, at, end.source, id),
  ]);
  const row = await pipelineOf(capabilities, id);
  if (row == null) throw new Error(`could not make the pipeline of ${input.repository}@${input.commit}`);
  return row;
}

/** `accepted` → `queued`: the run of the pipeline `id` took it at `queuedAt`. With `window`, only while
 * fewer than `window.perHour` build pipelines of `window.pushedBy` were queued since `window.since`.
 * Answers whether the row changed. */
export async function queuePipeline(
  capabilities: Capabilities<BindingsCapability>,
  id: string,
  queuedAt: string,
  window: { readonly pushedBy: string; readonly since: string; readonly perHour: number } | null | undefined,
): Promise<boolean> {
  const database = await tables(capabilities);
  if (window == null) {
    const result = await database
      .prepare("UPDATE pipelines SET state = 'queued', queued_at = ? WHERE id = ? AND state = 'accepted'")
      .bind(queuedAt, id)
      .run();
    return result.meta.changes > 0;
  }
  const result = await database
    .prepare(
      `UPDATE pipelines SET state = 'queued', queued_at = ?
       WHERE id = ? AND state = 'accepted' AND (
         SELECT COUNT(*) FROM pipelines
         WHERE kind = 'build' AND pushed_by = ? AND queued_at >= ? AND id <> ?
       ) < ?`,
    )
    .bind(queuedAt, id, window.pushedBy, window.since, id, window.perHour)
    .run();
  return result.meta.changes > 0;
}

/** `queued` → `running`: the pipeline `id` has a slot. Answers whether the row changed. */
export async function pipelineRunning(capabilities: Capabilities<BindingsCapability>, id: string): Promise<boolean> {
  const result = await (
    await tables(capabilities)
  )
    .prepare("UPDATE pipelines SET state = 'running' WHERE id = ? AND state = 'queued'")
    .bind(id)
    .run();
  return result.meta.changes > 0;
}

/** Ends the pipeline `id` with the outcome of its pipeline file: `passed` with its site, or the tag
 * and the first line of the error. Only a pipeline that is not ended changes. Answers whether the row
 * changed. */
export async function pipelineEnded(
  capabilities: Capabilities<WallClockCapability | BindingsCapability>,
  id: string,
  outcome:
    | { readonly _tag: "passed"; readonly site: string }
    | { readonly _tag: Exclude<PipelineFile["outcome"]["_tag"], "passed">; readonly error: string },
): Promise<boolean> {
  const passed = "site" in outcome;
  const result = await (
    await tables(capabilities)
  )
    .prepare(
      `UPDATE pipelines SET state = ?, site = ?, error = ?, ended_at = ?
       WHERE id = ? AND state IN ${ACTIVE}`,
    )
    .bind(
      outcome._tag,
      passed ? outcome.site : null,
      passed ? null : firstLine(outcome.error),
      isoTime(capabilities.clock.wall()),
      id,
    )
    .run();
  return result.meta.changes > 0;
}

/** The newest pipeline of an input, whatever its state, or null. */
export async function newestPipeline(
  capabilities: Capabilities<BindingsCapability>,
  input: Pick<PipelineStart, "kind" | "repository" | "commit">,
): Promise<PipelineRecord | null | undefined> {
  const row = await (
    await tables(capabilities)
  )
    .prepare(
      `SELECT ${PIPELINE_COLUMNS}, ${CURRENT_STEP} FROM pipelines
       WHERE kind = ? AND repository = ? AND "commit" = ?
       ORDER BY n DESC LIMIT 1`,
    )
    .bind(input.kind, input.repository, input.commit)
    .first<PipelineRecord>();
  return row;
}

/** The newest pipeline of kind `kind` of a draft whose state is `passed`, of any of its commits, or
 * null. */
export async function newestPassedOfBranch(
  capabilities: Capabilities<BindingsCapability>,
  kind: PipelineKind,
  repository: string,
  branch: string,
): Promise<PipelineRecord | null | undefined> {
  const row = await (
    await tables(capabilities)
  )
    .prepare(
      `SELECT ${PIPELINE_COLUMNS}, ${CURRENT_STEP} FROM pipelines
       WHERE kind = ? AND repository = ? AND branch = ? AND state = 'passed'
       ORDER BY created_at DESC, n DESC LIMIT 1`,
    )
    .bind(kind, repository, branch)
    .first<PipelineRecord>();
  return row;
}

/** The pipelines of one commit, newest first. */
const PIPELINES_OF_COMMIT = `SELECT ${PIPELINE_COLUMNS}, ${CURRENT_STEP} FROM pipelines WHERE repository = ? AND "commit" = ? ORDER BY created_at DESC, id DESC`;

/** Every pipeline of the commit, newest first. */
export async function pipelinesOf(
  capabilities: Capabilities<BindingsCapability>,
  repository: string,
  commit: string,
): Promise<PipelineRecord[]> {
  const result = await (
    await tables(capabilities)
  )
    .prepare(PIPELINES_OF_COMMIT)
    .bind(repository, commit)
    .all<PipelineRecord>();
  return result.results;
}

/** `pipelinesOf`, one time for each request. */
export function getPipelinesMemoized(
  capabilities: Capabilities<BindingsCapability | RunStorageCapability>,
  repository: string,
  commit: string,
): Promise<PipelineRecord[]> {
  return once(capabilities, `pipelines:${repository}:${commit}`, () => pipelinesOf(capabilities, repository, commit));
}

/** Every pipeline of each commit of `commits`, in the order of `commits`: one request to D1. */
export async function pipelinesOfCommits(
  capabilities: Capabilities<BindingsCapability>,
  commits: readonly { readonly repository: string; readonly commit: string }[],
): Promise<PipelineRecord[][]> {
  if (commits.length === 0) return [];
  await tables(capabilities);
  const results = await capabilities.bindings.DB.batch<PipelineRecord>(
    commits.map(({ repository, commit }) =>
      capabilities.bindings.DB.prepare(PIPELINES_OF_COMMIT).bind(repository, commit),
    ),
  );
  return results.map((result) => result.results);
}

/** The newest build that passed, of the pipelines of one commit, or null. */
export const currentOf = (builds: readonly PipelineRecord[]): PipelineRecord | null | undefined =>
  builds.filter((row) => row.kind === "build" && row.state === "passed").toSorted((a, b) => b.n - a.n)[0];

/** The newest build of the commit that passed, or null. */
export async function currentPipeline(
  capabilities: Capabilities<BindingsCapability>,
  repository: string,
  commit: string,
): Promise<PipelineRecord | null | undefined> {
  return currentOf(await pipelinesOf(capabilities, repository, commit));
}

/** The pipelines, newest first: of one repository when `repository` is given, of one branch when `branch` is
 * given, before `before` (the created_at of the last row of the page before) for the next page. */
export async function pipelines(
  capabilities: Capabilities<BindingsCapability>,
  options: {
    readonly repository?: string | null | undefined;
    readonly branch?: string | null | undefined;
    readonly before?: string | null | undefined;
  },
): Promise<PipelineRecord[]> {
  const where: string[] = [];
  const values: unknown[] = [];
  if (options.repository != null) {
    where.push("repository = ?");
    values.push(options.repository);
  }
  if (options.branch != null) {
    where.push("branch = ?");
    values.push(options.branch);
  }
  if (options.before != null) {
    where.push("created_at < ?");
    values.push(options.before);
  }
  const clause = where.length === 0 ? "" : ` WHERE ${where.join(" AND ")}`;
  const result = await (
    await tables(capabilities)
  )
    .prepare(
      `SELECT ${PIPELINE_COLUMNS}, ${CURRENT_STEP} FROM pipelines${clause} ORDER BY created_at DESC, id DESC LIMIT ${String(PAGE)}`,
    )
    .bind(...values)
    .all<PipelineRecord>();
  return result.results;
}

/** The pipeline with the id `id`, or null. */
export async function pipelineOf(
  capabilities: Capabilities<BindingsCapability>,
  id: string,
): Promise<PipelineRecord | null | undefined> {
  const row = await (
    await tables(capabilities)
  )
    .prepare(`SELECT ${PIPELINE_COLUMNS}, ${CURRENT_STEP} FROM pipelines WHERE id = ?`)
    .bind(id)
    .first<PipelineRecord>();
  return row;
}

/** Archives a repository: its pages and links give 404, and pushes and publishes are refused. The
 * git repository in Artifacts and the sites in R2 stay. Deleting its row restores it. */
export async function archiveRepository(
  capabilities: Capabilities<WallClockCapability | BindingsCapability>,
  repository: string,
  archivedBy: string,
): Promise<void> {
  await (
    await tables(capabilities)
  )
    .prepare(
      `INSERT INTO archived_repositories (repository, archived_by, archived_at) VALUES (?, ?, ?)
       ON CONFLICT(repository) DO UPDATE SET archived_by = excluded.archived_by, archived_at = excluded.archived_at`,
    )
    .bind(repository, archivedBy, isoTime(capabilities.clock.wall()))
    .run();
}

/** The archive row of `repository`, or null when it is not archived. */
export async function archivedRepository(
  capabilities: Capabilities<BindingsCapability>,
  repository: string,
): Promise<ArchivedRepository | null | undefined> {
  return (await tables(capabilities))
    .prepare("SELECT repository, archived_by, archived_at FROM archived_repositories WHERE repository = ?")
    .bind(repository)
    .first<ArchivedRepository>();
}

/** The names of the archived repositories. */
export async function archivedRepositories(capabilities: Capabilities<BindingsCapability>): Promise<string[]> {
  const result = await (
    await tables(capabilities)
  )
    .prepare("SELECT repository FROM archived_repositories ORDER BY repository")
    .all<{ readonly repository: string }>();
  return result.results.map(({ repository }) => repository);
}

/** `archivedRepositories`, one time for each request. */
export function getArchivedRepositoriesMemoized(
  capabilities: Capabilities<BindingsCapability | RunStorageCapability>,
): Promise<string[]> {
  return once(capabilities, "archived-repositories", () => archivedRepositories(capabilities));
}

/** The step rows of the pipeline `id`, in the order of its plan. */
export async function stepsOf(capabilities: Capabilities<BindingsCapability>, id: string): Promise<StepRecord[]> {
  return (
    await (
      await tables(capabilities)
    )
      .prepare("SELECT * FROM pipeline_steps WHERE pipeline = ? ORDER BY position")
      .bind(id)
      .all<StepRecord>()
  ).results;
}

/** `waiting` → `running` for the step `step` of the running pipeline `id`, when each earlier step
 * passed. Answers whether the row changed. */
export async function beginStep(
  capabilities: Capabilities<WallClockCapability | BindingsCapability>,
  id: string,
  step: StepName,
  copiedFrom: string | null | undefined,
): Promise<boolean> {
  const started = await (
    await tables(capabilities)
  )
    .prepare(`UPDATE pipeline_steps SET state = 'running', started_at = ?, copied_from = ?
    WHERE pipeline = ? AND step = ? AND state = 'waiting'
    AND EXISTS (SELECT 1 FROM pipelines WHERE id = ? AND state = 'running')
    AND NOT EXISTS (SELECT 1 FROM pipeline_steps earlier WHERE earlier.pipeline = ?
      AND earlier.position < pipeline_steps.position AND earlier.state <> 'passed')`)
    .bind(isoTime(capabilities.clock.wall()), valueOrNull(copiedFrom), id, step, id, id)
    .run();
  return started.meta.changes > 0;
}

/** `running` → the tag of `outcome` for the step `step` of the pipeline `id`. */
export async function endStep<N extends StepName>(
  capabilities: Capabilities<WallClockCapability | BindingsCapability>,
  id: string,
  step: N,
  outcome: StepOutcome<N>,
): Promise<void> {
  await (
    await tables(capabilities)
  )
    .prepare(`UPDATE pipeline_steps SET state = ?, ended_at = ?, error = ?
    WHERE pipeline = ? AND step = ? AND state = 'running'`)
    .bind(
      outcome._tag,
      isoTime(capabilities.clock.wall()),
      outcome._tag === "passed" ? null : firstLine(outcome.error),
      id,
      step,
    )
    .run();
}

/** The last successful narration for a site. An in-progress retry keeps the previous voices. */
export async function sitePipeline(
  capabilities: Capabilities<BindingsCapability>,
  site: string,
): Promise<string | null | undefined> {
  const row = await (
    await tables(capabilities)
  )
    .prepare("SELECT id FROM pipelines WHERE site=? AND state='passed' ORDER BY ended_at DESC, rowid DESC LIMIT 1")
    .bind(site)
    .first<{ id: string }>();
  return row?.id;
}
