// The records of the jobs and the archived repositories in D1: the lists, the pages and the top
// bar of a video page read them. The videos, the errors and the snapshot of a job stay in R2
// (`readJob` and `readSnapshot` of build.ts); no diff is stored. The history of a repository is
// main in git, not here (ADR 31; cache.ts). The Worker makes the table on first use (`tables`): an
// install has no schema step. Until aula v1 an install is disposable (ADR 27): a release changes
// the table in place.
//
// A job row has the id `<project>@<commit>/<kind>/<n>`, where `n` counts from 1 for each input of
// the kind (kind, project, commit and video). It is written before a job starts and updated while
// it runs and after it ends. The newest job that passed is the current job of its input: its site
// is the link of the commit. An archived repository row marks a repository as hidden and closed:
// its git repository and its sites stay, and deleting the row restores it.

import type { Capabilities } from "@beff/diy";
import type { Built } from "./build.ts";
import { type WallClockCapability, isoTime } from "./capabilities.ts";

/** The kind of work of a job. `mp4` will be another kind. */
export type JobKind = "build";

/** The state of a job, the same for every kind. A job over `buildsPerPersonPerHour` is `refused`:
 * it does not run. `stopped` is a job whose Container ended without a result. */
type JobState = "waiting" | "running" | "passed" | "failed" | "stopped" | "refused";

/** A job that starts or is refused: its kind, input, who started it and when. */
export interface JobStart {
  readonly kind: JobKind;
  readonly project: string;
  readonly branch: string;
  readonly commit: string;
  /** The video of the input for a kind that is of one video; null for a build. */
  readonly video?: string | null | undefined;
  /** The email of the person who pushed the commit, or null for a job that no push started
   * (a publish). */
  readonly pushedBy?: string | null | undefined;
  /** The time of the start, the push time for a push build (ISO 8601). */
  readonly startedAt?: string | null | undefined;
}

/** A job row. */
export interface JobRecord {
  readonly id: string;
  readonly kind: JobKind;
  readonly project: string;
  readonly branch: string;
  readonly commit: string;
  readonly video: string | null | undefined;
  readonly n: number;
  readonly state: JobState;
  readonly step: string | null | undefined;
  readonly site: string | null | undefined;
  readonly error: string | null | undefined;
  readonly pushed_by: string | null | undefined;
  readonly started_at: string;
  readonly ended_at: string | null | undefined;
}

/** An archived repository: who archived it, and when. */
export interface ArchivedRepository {
  readonly repository: string;
  readonly archived_by: string;
  readonly archived: string;
}

/** The lists return this many rows: the newest first. */
const PAGE = 50;

const JOB_COLUMNS = `id, kind, project, branch, "commit", video, n, state, step, site, error, pushed_by, started_at, ended_at`;

/** The first line of an error, as the list line of an older job keeps it. */
const firstLine = (text: string): string => text.split("\n")[0] ?? "";

/** A value that SQL or a record stores as null when it is absent. */
const valueOrNull = <T>(value: T | null | undefined): T | null | undefined => (value == null ? null : value);

/** The tables and their indexes. */
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS jobs (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    project TEXT NOT NULL,
    branch TEXT NOT NULL,
    "commit" TEXT NOT NULL,
    video TEXT,
    n INTEGER NOT NULL,
    state TEXT NOT NULL,
    step TEXT,
    site TEXT,
    error TEXT,
    pushed_by TEXT,
    started_at TEXT NOT NULL,
    ended_at TEXT
  )`,
  // SQLite treats NULLs as different values in a unique index: the coalesce makes the unique
  // constraint hold for the build kind, whose video is null.
  `CREATE UNIQUE INDEX IF NOT EXISTS jobs_input_n ON jobs (kind, project, "commit", COALESCE(video, ''), n)`,
  "CREATE INDEX IF NOT EXISTS jobs_project_started_at ON jobs (project, started_at)",
  "CREATE INDEX IF NOT EXISTS jobs_pushed_by_started_at ON jobs (pushed_by, started_at)",
  "CREATE INDEX IF NOT EXISTS jobs_site ON jobs (site)",
  `CREATE TABLE IF NOT EXISTS archived_repositories (
    repository TEXT PRIMARY KEY,
    archived_by TEXT NOT NULL,
    archived TEXT NOT NULL
  )`,
];

/** The databases of this isolate that have the tables. */
const made = new WeakSet<D1Database>();

/** `db`, after it has the tables: the first call of an isolate makes them if they are absent. */
async function tables(db: D1Database): Promise<D1Database> {
  if (!made.has(db)) {
    await db.batch(SCHEMA.map((sql) => db.prepare(sql)));
    made.add(db);
  }
  return db;
}

/** How many build jobs of `pushedBy` are in the hour from `since`, and the push time of the
 * oldest. `except` leaves out one job (the job that asks if it may start). */
export async function buildsSince(
  db: D1Database,
  pushedBy: string,
  since: string,
  except?: string | null | undefined,
): Promise<{ readonly count: number; readonly oldest: string | null | undefined }> {
  const row = await (
    await tables(db)
  )
    .prepare(
      `SELECT COUNT(*) AS count, MIN(started_at) AS oldest FROM jobs
       WHERE kind = 'build' AND pushed_by = ? AND started_at >= ? AND state <> 'refused' AND id <> ?`,
    )
    .bind(pushedBy, since, except ?? "")
    .first<{ readonly count: number; readonly oldest: string | null | undefined }>();
  return { count: row?.count ?? 0, oldest: row?.oldest };
}

/** Whether a job is waiting or running: a new job of its input may not start yet. */
export const jobIsActive = (row: Pick<JobRecord, "state">): boolean =>
  row.state === "waiting" || row.state === "running";

/** Inserts a new job of an input: its `n` is one more than the greatest of the input, in one
 * statement, so two starts never get the same `n`. With `whenIdle`, it inserts only when the
 * newest job of the input is not waiting or running. Its row starts `waiting`. */
async function insertJob(
  capabilities: Capabilities<WallClockCapability>,
  db: D1Database,
  input: JobStart,
  whenIdle: boolean,
): Promise<JobRecord | null | undefined> {
  const database = await tables(db);
  const video = valueOrNull(input.video);
  const pushedBy = valueOrNull(input.pushedBy);
  const startedAt = input.startedAt ?? isoTime(capabilities.clock.wall());
  const prefix = `${input.project}@${input.commit}/${input.kind}/`;
  const guard = whenIdle
    ? `WHERE COALESCE((SELECT state FROM jobs
                     WHERE kind = ? AND project = ? AND "commit" = ? AND video IS ?
                     ORDER BY n DESC LIMIT 1), '') NOT IN ('waiting', 'running')`
    : "";
  const args = [
    prefix,
    input.kind,
    input.project,
    input.branch,
    input.commit,
    video,
    pushedBy,
    startedAt,
    input.kind,
    input.project,
    input.commit,
    video,
    ...(whenIdle ? [input.kind, input.project, input.commit, video] : []),
  ];
  return await database
    .prepare(
      `INSERT INTO jobs (id, kind, project, branch, "commit", video, n, state, step, site, error, pushed_by, started_at, ended_at)
       SELECT ? || CAST(next.n AS TEXT), ?, ?, ?, ?, ?, next.n, 'waiting', NULL, NULL, NULL, ?, ?, NULL
       FROM (SELECT COALESCE(MAX(n), 0) + 1 AS n FROM jobs
             WHERE kind = ? AND project = ? AND "commit" = ? AND video IS ?) AS next
       ${guard}
       RETURNING ${JOB_COLUMNS}`,
    )
    .bind(...args)
    .first<JobRecord>();
}

/** A new job of an input: its `n` is one more than the greatest of the input. Its row starts
 * `waiting`. */
export async function newJob(
  capabilities: Capabilities<WallClockCapability>,
  db: D1Database,
  input: JobStart,
): Promise<JobRecord> {
  const row = await insertJob(capabilities, db, input, false);
  if (row == null) throw new Error(`could not make a job for ${input.project}@${input.commit}`);
  return row;
}

/** A new job of a retry of the input: its `n` is one more than the greatest of the input, and it
 * inserts only when the newest job of the input is not waiting or running. Null when a job of the
 * input is waiting or running. */
export async function newRetryJob(
  capabilities: Capabilities<WallClockCapability>,
  db: D1Database,
  input: JobStart,
): Promise<JobRecord | null | undefined> {
  return await insertJob(capabilities, db, input, true);
}

/** The first job of an input: it inserts `n = 1` only when the input has no job (a push event that
 * Artifacts sends twice makes one job). Returns the job of the input, new or present. */
export async function newJobOnce(db: D1Database, input: JobStart & { readonly startedAt: string }): Promise<JobRecord> {
  const database = await tables(db);
  const video = valueOrNull(input.video);
  const pushedBy = valueOrNull(input.pushedBy);
  const { startedAt } = input;
  await database
    .prepare(
      `INSERT INTO jobs (id, kind, project, branch, "commit", video, n, state, step, site, error, pushed_by, started_at, ended_at)
       SELECT ?, ?, ?, ?, ?, ?, 1, 'waiting', NULL, NULL, NULL, ?, ?, NULL
       WHERE NOT EXISTS (
         SELECT 1 FROM jobs WHERE kind = ? AND project = ? AND "commit" = ? AND video IS ?
       )
       ON CONFLICT DO NOTHING`,
    )
    .bind(
      `${input.project}@${input.commit}/${input.kind}/1`,
      input.kind,
      input.project,
      input.branch,
      input.commit,
      video,
      pushedBy,
      startedAt,
      input.kind,
      input.project,
      input.commit,
      video,
    )
    .run();
  const row = await database
    .prepare(
      `SELECT ${JOB_COLUMNS} FROM jobs
       WHERE kind = ? AND project = ? AND "commit" = ? AND video IS ?
       ORDER BY n ASC LIMIT 1`,
    )
    .bind(input.kind, input.project, input.commit, video)
    .first<JobRecord>();
  if (row == null) throw new Error(`could not make a job for ${input.project}@${input.commit}`);
  return row;
}

/** Marks the waiting job `id` as `running` when it may start. With `window`, the job starts only
 * while fewer than `window.perHour` build jobs of `window.pushedBy` run or ended since
 * `window.since`; it answers whether the job may start. */
export async function claimJobStart(
  db: D1Database,
  id: string,
  window?: { readonly pushedBy: string; readonly since: string; readonly perHour: number } | null | undefined,
): Promise<boolean> {
  const database = await tables(db);
  if (window == null) {
    const result = await database
      .prepare("UPDATE jobs SET state = 'running' WHERE id = ? AND state = 'waiting'")
      .bind(id)
      .run();
    return result.meta.changes > 0;
  }
  const result = await database
    .prepare(
      `UPDATE jobs SET state = 'running'
       WHERE id = ? AND state = 'waiting' AND (
         SELECT COUNT(*) FROM jobs
         WHERE kind = 'build' AND pushed_by = ? AND started_at >= ?
           AND state NOT IN ('refused', 'waiting') AND id <> ?
       ) < ?`,
    )
    .bind(id, window.pushedBy, window.since, id, window.perHour)
    .run();
  return result.meta.changes > 0;
}

/** The step now of the running job `id`, and its state `running`. */
export async function setJobStep(db: D1Database, id: string, step: string): Promise<void> {
  await (await tables(db)).prepare("UPDATE jobs SET state = 'running', step = ? WHERE id = ?").bind(step, id).run();
}

/** The job `id` ended: `passed` with its site, `refused` with its errors, `failed` with the step
 * that failed, or `stopped` when its Container ended without a result. */
export async function jobEnded(
  capabilities: Capabilities<WallClockCapability>,
  db: D1Database,
  id: string,
  built: Built,
  step: string | null | undefined,
  stopped?: boolean | null | undefined,
): Promise<void> {
  const failed = "errors" in built;
  const state: JobState = !failed
    ? "passed"
    : built.refused === true
      ? "refused"
      : stopped === true
        ? "stopped"
        : "failed";
  const site = failed ? null : built.site;
  const failedStep = failed ? valueOrNull(step) : null;
  const error = failed ? firstLine(built.errors) : null;
  await (
    await tables(db)
  )
    .prepare("UPDATE jobs SET state = ?, step = ?, site = ?, error = ?, ended_at = ? WHERE id = ?")
    .bind(state, failedStep, site, error, isoTime(capabilities.clock.wall()), id)
    .run();
}

/** The newest job of an input, whatever its state, or null. */
export async function newestJob(
  db: D1Database,
  input: Pick<JobStart, "kind" | "project" | "commit" | "video">,
): Promise<JobRecord | null | undefined> {
  const row = await (
    await tables(db)
  )
    .prepare(
      `SELECT ${JOB_COLUMNS} FROM jobs
       WHERE kind = ? AND project = ? AND "commit" = ? AND video IS ?
       ORDER BY n DESC LIMIT 1`,
    )
    .bind(input.kind, input.project, input.commit, valueOrNull(input.video))
    .first<JobRecord>();
  return row;
}

/** The newest job of the input whose state is `passed`, or null. */
export async function currentJob(
  db: D1Database,
  kind: JobKind,
  project: string,
  commit: string,
  video?: string | null | undefined,
): Promise<JobRecord | null | undefined> {
  const row = await (
    await tables(db)
  )
    .prepare(
      `SELECT ${JOB_COLUMNS} FROM jobs
       WHERE kind = ? AND project = ? AND "commit" = ? AND video IS ? AND state = 'passed'
       ORDER BY n DESC LIMIT 1`,
    )
    .bind(kind, project, commit, valueOrNull(video))
    .first<JobRecord>();
  return row;
}

/** Every job of the commit, newest first. */
export async function jobsOf(db: D1Database, project: string, commit: string): Promise<JobRecord[]> {
  const result = await (
    await tables(db)
  )
    .prepare(`SELECT ${JOB_COLUMNS} FROM jobs WHERE project = ? AND "commit" = ? ORDER BY started_at DESC, id DESC`)
    .bind(project, commit)
    .all<JobRecord>();
  return result.results;
}

/** The jobs, newest first: of one project when `project` is given, of one branch when `branch` is
 * given, before `before` (the started_at of the last row of the page before) for the next page. */
export async function jobs(
  db: D1Database,
  options: {
    readonly project?: string | null | undefined;
    readonly branch?: string | null | undefined;
    readonly before?: string | null | undefined;
  },
): Promise<JobRecord[]> {
  const where: string[] = [];
  const values: unknown[] = [];
  if (options.project != null) {
    where.push("project = ?");
    values.push(options.project);
  }
  if (options.branch != null) {
    where.push("branch = ?");
    values.push(options.branch);
  }
  if (options.before != null) {
    where.push("started_at < ?");
    values.push(options.before);
  }
  const clause = where.length === 0 ? "" : ` WHERE ${where.join(" AND ")}`;
  const result = await (
    await tables(db)
  )
    .prepare(`SELECT ${JOB_COLUMNS} FROM jobs${clause} ORDER BY started_at DESC, id DESC LIMIT ${String(PAGE)}`)
    .bind(...values)
    .all<JobRecord>();
  return result.results;
}

/** The job with the id `id`, or null. */
export async function jobOf(db: D1Database, id: string): Promise<JobRecord | null | undefined> {
  const row = await (
    await tables(db)
  )
    .prepare(`SELECT ${JOB_COLUMNS} FROM jobs WHERE id = ?`)
    .bind(id)
    .first<JobRecord>();
  return row;
}

/** Archives a repository: its pages and links give 404, and pushes and publishes are refused. The
 * git repository in Artifacts and the sites in R2 stay. Deleting its row restores it. */
export async function archiveRepository(
  capabilities: Capabilities<WallClockCapability>,
  db: D1Database,
  repository: string,
  archivedBy: string,
): Promise<void> {
  await (
    await tables(db)
  )
    .prepare(
      `INSERT INTO archived_repositories (repository, archived_by, archived) VALUES (?, ?, ?)
       ON CONFLICT(repository) DO UPDATE SET archived_by = excluded.archived_by, archived = excluded.archived`,
    )
    .bind(repository, archivedBy, isoTime(capabilities.clock.wall()))
    .run();
}

/** The archive row of `repository`, or null when it is not archived. */
export async function archivedRepository(
  db: D1Database,
  repository: string,
): Promise<ArchivedRepository | null | undefined> {
  return (await tables(db))
    .prepare("SELECT repository, archived_by, archived FROM archived_repositories WHERE repository = ?")
    .bind(repository)
    .first<ArchivedRepository>();
}

/** The names of the archived repositories. */
export async function archivedRepositories(db: D1Database): Promise<string[]> {
  const result = await (
    await tables(db)
  )
    .prepare("SELECT repository FROM archived_repositories ORDER BY repository")
    .all<{ readonly repository: string }>();
  return result.results.map(({ repository }) => repository);
}
