// The records of the pipelines and the archived repositories in D1: the lists, the pages and the top
// bar of a video page read them. The videos, the errors and the snapshot of a pipeline stay in R2
// (`readPipeline` and `readSnapshot` of build.ts); no diff is stored. The history of a repository is
// main in git, not here (ADR 31; cache.ts). The Worker makes the table on first use (`tables`): an
// install has no schema step. Until aula v1 an install is disposable (ADR 27): a release changes
// the table in place.
//
// A pipeline row has the id `<project>@<commit>/<kind>/<n>`, where `n` counts from 1 for each input of
// the kind (kind, repository, commit and video). The newest pipeline that passed is the current pipeline of its
// input: its site is the link of the commit.
//
// The states of a pipeline (ADR 39): `accepted` → `queued` → `running` → `passed`, `failed`, `refused`
// or `stopped`. Only the Durable Object `Pipeline` of a pipeline writes its row (pipeline.ts), and each write of a
// state is one `UPDATE … WHERE id = ? AND state = <from>`: a write from another state changes no
// row, so an ended pipeline never changes. An archived repository row marks a repository as hidden and closed:
// its git repository and its sites stay, and deleting the row restores it.

import type { Capabilities } from "@beff/diy";
import type { Built } from "./build.ts";
import { type BindingsCapability, type WallClockCapability, isoTime } from "./capabilities.ts";

/** The kind of work of a pipeline. `mp4` will be another kind. */
export type PipelineKind = "build";

/** The state of a pipeline, the same for every kind (ADR 39). `accepted`: the app wrote its row, and no
 * run has it. `queued`: its run has it and waits for a slot of `buildsAtOnce`. `running`: it has a
 * slot. The four others are ended. A pipeline over `buildsPerPersonPerHour` is `refused`: it does not
 * run. `stopped` is a pipeline with no result whose cause is the install: it did not start, its run
 * stopped, or it passed its deadline. */
type PipelineState = "accepted" | "queued" | "running" | "passed" | "failed" | "refused" | "stopped";

/** The states of a pipeline that is not ended, as SQL. */
const ACTIVE = "('accepted', 'queued', 'running')";

/** The input of a pipeline: its kind, its input and who started it. */
export interface PipelineStart {
  readonly kind: PipelineKind;
  readonly repository: string;
  readonly branch: string;
  readonly commit: string;
  /** The video of the input for a kind that is of one video; null for a build. */
  readonly video?: string | null | undefined;
  /** The email of the person who pushed the commit, or null for a pipeline that no push started
   * (a publish). */
  readonly pushedBy?: string | null | undefined;
}

/** A pipeline row. */
export interface PipelineRecord {
  readonly id: string;
  readonly kind: PipelineKind;
  readonly repository: string;
  readonly branch: string;
  readonly commit: string;
  readonly video: string | null | undefined;
  readonly n: number;
  readonly state: PipelineState;
  readonly step: string | null | undefined;
  readonly site: string | null | undefined;
  readonly error: string | null | undefined;
  readonly pushed_by: string | null | undefined;
  /** The time of the row: for a push, the push time. */
  readonly created_at: string;
  /** The time its run took it (`accepted` → `queued`), or null. `buildsPerPersonPerHour` counts
   * only the pipelines that have it. */
  readonly queued_at: string | null | undefined;
  readonly ended_at: string | null | undefined;
}

/** An archived repository: who archived it, and when. */
export interface ArchivedRepository {
  readonly repository: string;
  readonly archived_by: string;
  readonly archived_at: string;
}

/** The lists return this many rows: the newest first. */
const PAGE = 50;

const PIPELINE_COLUMNS = `id, kind, repository, branch, "commit", video, n, state, step, site, error, pushed_by, created_at, queued_at, ended_at`;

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
    video TEXT,
    n INTEGER NOT NULL,
    state TEXT NOT NULL,
    step TEXT,
    site TEXT,
    error TEXT,
    pushed_by TEXT,
    created_at TEXT NOT NULL,
    queued_at TEXT,
    ended_at TEXT, copied_from TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS pipeline_steps (
    pipeline TEXT NOT NULL REFERENCES pipelines(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    name TEXT NOT NULL,
    state TEXT NOT NULL,
    started_at TEXT,
    ended_at TEXT,
    error TEXT,
    input TEXT NOT NULL,
    result TEXT,
    copied_from TEXT,
    PRIMARY KEY (pipeline, name), UNIQUE(pipeline, position)
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS running_step ON pipeline_steps(pipeline) WHERE state = 'running'`,
  `CREATE TRIGGER IF NOT EXISTS plan_pipeline AFTER INSERT ON pipelines BEGIN
     INSERT INTO pipeline_steps (pipeline, position, name, state, input)
       VALUES (NEW.id, 0, 'site', 'waiting', NEW."commit"),
              (NEW.id, 1, 'narration', 'waiting', NEW.id || '/site');
     UPDATE pipeline_steps SET state='passed',started_at=NEW.created_at,ended_at=NEW.ended_at,
        result=NEW.id || '/' || name,copied_from=NEW.copied_from WHERE pipeline=NEW.id AND NEW.state='passed';
   END`,
  // SQLite treats NULLs as different values in a unique index: the coalesce makes the unique
  // constraint hold for the build kind, whose video is null.
  `CREATE UNIQUE INDEX IF NOT EXISTS pipelines_input_n ON pipelines (kind, repository, "commit", COALESCE(video, ''), n)`,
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

/** Inserts the pipeline `n` of an input as `accepted`, only when `n` is the next number of the input
 * and no pipeline of the input is not ended: `n` = 1 for a commit with no pipeline (a push), or one more than
 * the newest, ended pipeline (a retry). Answers whether it inserted the row. */
export async function acceptPipeline(
  capabilities: Capabilities<BindingsCapability>,
  input: PipelineStart,
  n: number,
  createdAt: string,
): Promise<boolean> {
  const video = valueOrNull(input.video);
  const result = await (
    await tables(capabilities)
  )
    .prepare(
      `INSERT INTO pipelines (id, kind, repository, branch, "commit", video, n, state, pushed_by, created_at)
       SELECT ?, ?, ?, ?, ?, ?, ?, 'accepted', ?, ?
       WHERE (SELECT COALESCE(MAX(n), 0) FROM pipelines
              WHERE kind = ? AND repository = ? AND "commit" = ? AND video IS ?) = ?
         AND NOT EXISTS (SELECT 1 FROM pipelines
              WHERE kind = ? AND repository = ? AND "commit" = ? AND video IS ? AND state IN ${ACTIVE})
       ON CONFLICT DO NOTHING`,
    )
    .bind(
      pipelineIdOf(input, n),
      input.kind,
      input.repository,
      input.branch,
      input.commit,
      video,
      n,
      valueOrNull(input.pushedBy),
      createdAt,
      input.kind,
      input.repository,
      input.commit,
      video,
      n - 1,
      input.kind,
      input.repository,
      input.commit,
      video,
    )
    .run();
  return result.meta.changes > 0;
}

/** Inserts the pipeline 1 of the squash commit of a publish: `running` when the merge of the publish
 * builds it (its run has the slot and the Container), or `passed` with `site` when it is a copy of
 * the draft's pipeline (same tree, no run). The squash commit is new, so it has no pipeline. */
export async function newPublishPipeline(
  capabilities: Capabilities<BindingsCapability>,
  input: PipelineStart,
  at: string,
  end:
    | { readonly state: "running" }
    | { readonly state: "passed"; readonly site: string; readonly source?: string | null | undefined },
): Promise<PipelineRecord> {
  const passed = end.state === "passed";
  const row = await (
    await tables(capabilities)
  )
    .prepare(
      `INSERT INTO pipelines (id, kind, repository, branch, "commit", video, n, state, site, pushed_by, created_at, queued_at, ended_at, copied_from)
       VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?)
       RETURNING ${PIPELINE_COLUMNS}`,
    )
    .bind(
      pipelineIdOf(input, 1),
      input.kind,
      input.repository,
      input.branch,
      input.commit,
      valueOrNull(input.video),
      end.state,
      passed ? end.site : null,
      valueOrNull(input.pushedBy),
      at,
      at,
      passed ? at : null,
      passed ? valueOrNull(end.source) : null,
    )
    .first<PipelineRecord>();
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

/** The step now of the pipeline `id`, while it is `running`. */
export async function setPipelineStep(
  capabilities: Capabilities<BindingsCapability>,
  id: string,
  step: string,
): Promise<void> {
  await (
    await tables(capabilities)
  )
    .prepare("UPDATE pipelines SET step = ? WHERE id = ? AND state = 'running'")
    .bind(step, id)
    .run();
}

/** Ends the pipeline `id` with its result `built` (the result in R2): `passed` with its site, or the
 * state of its errors, with the step that failed. Only a pipeline that is not ended changes. Answers
 * whether the row changed. */
export async function pipelineEnded(
  capabilities: Capabilities<WallClockCapability | BindingsCapability>,
  id: string,
  built: Built,
  step: string | null | undefined,
): Promise<boolean> {
  const failed = "errors" in built;
  const result = await (
    await tables(capabilities)
  )
    .prepare(
      `UPDATE pipelines SET state = ?, step = ?, site = ?, error = ?, ended_at = ?
       WHERE id = ? AND state IN ${ACTIVE}`,
    )
    .bind(
      failed ? built.state : "passed",
      failed ? valueOrNull(step) : null,
      failed ? null : built.site,
      failed ? firstLine(built.errors) : null,
      isoTime(capabilities.clock.wall()),
      id,
    )
    .run();
  return result.meta.changes > 0;
}

/** The newest pipeline of an input, whatever its state, or null. */
export async function newestPipeline(
  capabilities: Capabilities<BindingsCapability>,
  input: Pick<PipelineStart, "kind" | "repository" | "commit" | "video">,
): Promise<PipelineRecord | null | undefined> {
  const row = await (
    await tables(capabilities)
  )
    .prepare(
      `SELECT ${PIPELINE_COLUMNS} FROM pipelines
       WHERE kind = ? AND repository = ? AND "commit" = ? AND video IS ?
       ORDER BY n DESC LIMIT 1`,
    )
    .bind(input.kind, input.repository, input.commit, valueOrNull(input.video))
    .first<PipelineRecord>();
  return row;
}

/** The newest pipeline of the input whose state is `passed`, or null. */
export async function currentPipeline(
  capabilities: Capabilities<BindingsCapability>,
  kind: PipelineKind,
  repository: string,
  commit: string,
  video?: string | null | undefined,
): Promise<PipelineRecord | null | undefined> {
  const row = await (
    await tables(capabilities)
  )
    .prepare(
      `SELECT ${PIPELINE_COLUMNS} FROM pipelines
       WHERE kind = ? AND repository = ? AND "commit" = ? AND video IS ? AND state = 'passed'
       ORDER BY n DESC LIMIT 1`,
    )
    .bind(kind, repository, commit, valueOrNull(video))
    .first<PipelineRecord>();
  return row;
}

/** Every pipeline of the commit, newest first. */
export async function pipelinesOf(
  capabilities: Capabilities<BindingsCapability>,
  repository: string,
  commit: string,
): Promise<PipelineRecord[]> {
  const result = await (
    await tables(capabilities)
  )
    .prepare(
      `SELECT ${PIPELINE_COLUMNS} FROM pipelines WHERE repository = ? AND "commit" = ? ORDER BY created_at DESC, id DESC`,
    )
    .bind(repository, commit)
    .all<PipelineRecord>();
  return result.results;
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
      `SELECT ${PIPELINE_COLUMNS} FROM pipelines${clause} ORDER BY created_at DESC, id DESC LIMIT ${String(PAGE)}`,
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
    .prepare(`SELECT ${PIPELINE_COLUMNS} FROM pipelines WHERE id = ?`)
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

export type Stage = "site" | "narration";

interface StageRow {
  readonly name: Stage;
  readonly state: "waiting" | "running" | "passed" | "failed" | "stopped";
  readonly started_at: string | null | undefined;
  readonly ended_at: string | null | undefined;
  readonly error: string | null | undefined;
  readonly input: string;
  readonly result: string | null | undefined;
  readonly copied_from: string | null | undefined;
}

export async function stagesOf(capabilities: Capabilities<BindingsCapability>, id: string): Promise<StageRow[]> {
  return (
    await (
      await tables(capabilities)
    )
      .prepare("SELECT * FROM pipeline_steps WHERE pipeline = ? ORDER BY position")
      .bind(id)
      .all<StageRow>()
  ).results;
}

export async function beginStage(
  capabilities: Capabilities<WallClockCapability | BindingsCapability>,
  id: string,
  name: Stage,
  copiedFrom: string | null | undefined,
): Promise<boolean> {
  const db = await tables(capabilities);
  const started = await db
    .prepare(`UPDATE pipeline_steps SET state='running', started_at=?, copied_from=?
    WHERE pipeline=? AND name=? AND state='waiting'
    AND EXISTS (SELECT 1 FROM pipelines WHERE id=? AND state='running')
    AND NOT EXISTS (SELECT 1 FROM pipeline_steps earlier WHERE earlier.pipeline=? AND earlier.position < pipeline_steps.position AND earlier.state <> 'passed')`)
    .bind(isoTime(capabilities.clock.wall()), valueOrNull(copiedFrom), id, name, id, id)
    .run();
  if (started.meta.changes === 0) return false;
  await setPipelineStep(capabilities, id, name);
  return true;
}

export async function endStage(
  capabilities: Capabilities<WallClockCapability | BindingsCapability>,
  id: string,
  name: Stage,
  built: Built,
): Promise<void> {
  const failed = "errors" in built;
  await (
    await tables(capabilities)
  )
    .prepare(`UPDATE pipeline_steps SET state=?, ended_at=?, error=?, result=?
    WHERE pipeline=? AND name=? AND state='running'`)
    .bind(
      failed ? (built.state === "stopped" ? "stopped" : "failed") : "passed",
      isoTime(capabilities.clock.wall()),
      failed ? firstLine(built.errors) : null,
      id + "/" + name,
      id,
      name,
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
