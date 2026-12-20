// The records of the jobs and the archived repositories in D1: the lists, the pages and the top
// bar of a video page read them. The videos, the errors and the snapshot of a job stay in R2
// (`readJob` and `readSnapshot` of build.ts); no diff is stored. The history of a repository is
// main in git, not here (ADR 31; cache.ts). The Worker makes the table on first use (`tables`): an
// install has no schema step. Until aula v1 an install is disposable (ADR 27): a release changes
// the table in place.
//
// A job row has the id `<project>@<commit>/<kind>/<n>`, where `n` counts from 1 for each input of
// the kind (kind, repository, commit and video). The newest job that passed is the current job of its
// input: its site is the link of the commit.
//
// The states of a job (ADR 39): `accepted` → `queued` → `running` → `passed`, `failed`, `refused`
// or `stopped`. Only the Durable Object `Job` of a job writes its row (job.ts), and each write of a
// state is one `UPDATE … WHERE id = ? AND state = <from>`: a write from another state changes no
// row, so an ended job never changes. An archived repository row marks a repository as hidden and closed:
// its git repository and its sites stay, and deleting the row restores it.

import type { Capabilities } from "@beff/diy";
import type { Built } from "./build.ts";
import { type BindingsCapability, type WallClockCapability, isoTime } from "./capabilities.ts";

/** The kind of work of a job. `mp4` will be another kind. */
export type JobKind = "build";

/** The state of a job, the same for every kind (ADR 39). `accepted`: the app wrote its row, and no
 * run has it. `queued`: its run has it and waits for a slot of `buildsAtOnce`. `running`: it has a
 * slot. The four others are ended. A job over `buildsPerPersonPerHour` is `refused`: it does not
 * run. `stopped` is a job with no result whose cause is the install: it did not start, its run
 * stopped, or it passed its deadline. */
type JobState = "accepted" | "queued" | "running" | "passed" | "failed" | "refused" | "stopped";

/** The states of a job that is not ended, as SQL. */
const ACTIVE = "('accepted', 'queued', 'running')";

/** The input of a job: its kind, its input and who started it. */
export interface JobStart {
  readonly kind: JobKind;
  readonly repository: string;
  readonly branch: string;
  readonly commit: string;
  /** The video of the input for a kind that is of one video; null for a build. */
  readonly video?: string | null | undefined;
  /** The email of the person who pushed the commit, or null for a job that no push started
   * (a publish). */
  readonly pushedBy?: string | null | undefined;
}

/** A job row. */
export interface JobRecord {
  readonly id: string;
  readonly kind: JobKind;
  readonly repository: string;
  readonly branch: string;
  readonly commit: string;
  readonly video: string | null | undefined;
  readonly n: number;
  readonly state: JobState;
  readonly step: string | null | undefined;
  readonly site: string | null | undefined;
  readonly error: string | null | undefined;
  readonly pushed_by: string | null | undefined;
  /** The time of the row: for a push, the push time. */
  readonly created_at: string;
  /** The time its run took it (`accepted` → `queued`), or null. `buildsPerPersonPerHour` counts
   * only the jobs that have it. */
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

const JOB_COLUMNS = `id, kind, repository, branch, "commit", video, n, state, step, site, error, pushed_by, created_at, queued_at, ended_at`;

/** The first line of an error, as the list line of an older job keeps it. */
const firstLine = (text: string): string => text.split("\n")[0] ?? "";

/** A value that SQL or a record stores as null when it is absent. */
const valueOrNull = <T>(value: T | null | undefined): T | null | undefined => (value == null ? null : value);

/** The tables and their indexes. */
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS jobs (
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
    ended_at TEXT
  )`,
  // SQLite treats NULLs as different values in a unique index: the coalesce makes the unique
  // constraint hold for the build kind, whose video is null.
  `CREATE UNIQUE INDEX IF NOT EXISTS jobs_input_n ON jobs (kind, repository, "commit", COALESCE(video, ''), n)`,
  "CREATE INDEX IF NOT EXISTS jobs_repository_created_at ON jobs (repository, created_at)",
  "CREATE INDEX IF NOT EXISTS jobs_pushed_by_queued_at ON jobs (pushed_by, queued_at)",
  "CREATE INDEX IF NOT EXISTS jobs_site ON jobs (site)",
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

/** How many build jobs of `pushedBy` started (were queued) in the hour from `since`, and the time
 * of the oldest. `except` leaves out one job (the job that asks if it may start). */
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
      `SELECT COUNT(*) AS count, MIN(queued_at) AS oldest FROM jobs
       WHERE kind = 'build' AND pushed_by = ? AND queued_at >= ? AND id <> ?`,
    )
    .bind(pushedBy, since, except)
    .first<{ readonly count: number; readonly oldest: string | null | undefined }>();
  return { count: row?.count ?? 0, oldest: row?.oldest };
}

/** Whether a job is not ended: a new job of its input may not start yet. */
export const jobIsActive = (row: Pick<JobRecord, "state">): boolean =>
  row.state === "accepted" || row.state === "queued" || row.state === "running";

/** The id of the job `n` of an input. */
export const jobIdOf = (input: Pick<JobStart, "kind" | "repository" | "commit">, n: number): string =>
  `${input.repository}@${input.commit}/${input.kind}/${String(n)}`;

/** Inserts the job `n` of an input as `accepted`, only when `n` is the next number of the input
 * and no job of the input is not ended: `n` = 1 for a commit with no job (a push), or one more than
 * the newest, ended job (a retry). Answers whether it inserted the row. */
export async function acceptJob(
  capabilities: Capabilities<BindingsCapability>,
  input: JobStart,
  n: number,
  createdAt: string,
): Promise<boolean> {
  const video = valueOrNull(input.video);
  const result = await (
    await tables(capabilities)
  )
    .prepare(
      `INSERT INTO jobs (id, kind, repository, branch, "commit", video, n, state, pushed_by, created_at)
       SELECT ?, ?, ?, ?, ?, ?, ?, 'accepted', ?, ?
       WHERE (SELECT COALESCE(MAX(n), 0) FROM jobs
              WHERE kind = ? AND repository = ? AND "commit" = ? AND video IS ?) = ?
         AND NOT EXISTS (SELECT 1 FROM jobs
              WHERE kind = ? AND repository = ? AND "commit" = ? AND video IS ? AND state IN ${ACTIVE})
       ON CONFLICT DO NOTHING`,
    )
    .bind(
      jobIdOf(input, n),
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

/** Inserts the job 1 of the squash commit of a publish: `running` when the merge of the publish
 * builds it (its run has the slot and the Container), or `passed` with `site` when it is a copy of
 * the draft's job (same tree, no run). The squash commit is new, so it has no job. */
export async function newPublishJob(
  capabilities: Capabilities<BindingsCapability>,
  input: JobStart,
  at: string,
  end: { readonly state: "running" } | { readonly state: "passed"; readonly site: string },
): Promise<JobRecord> {
  const passed = end.state === "passed";
  const row = await (
    await tables(capabilities)
  )
    .prepare(
      `INSERT INTO jobs (id, kind, repository, branch, "commit", video, n, state, site, pushed_by, created_at, queued_at, ended_at)
       VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?)
       RETURNING ${JOB_COLUMNS}`,
    )
    .bind(
      jobIdOf(input, 1),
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
    )
    .first<JobRecord>();
  if (row == null) throw new Error(`could not make the job of ${input.repository}@${input.commit}`);
  return row;
}

/** `accepted` → `queued`: the run of the job `id` took it at `queuedAt`. With `window`, only while
 * fewer than `window.perHour` build jobs of `window.pushedBy` were queued since `window.since`.
 * Answers whether the row changed. */
export async function queueJob(
  capabilities: Capabilities<BindingsCapability>,
  id: string,
  queuedAt: string,
  window: { readonly pushedBy: string; readonly since: string; readonly perHour: number } | null | undefined,
): Promise<boolean> {
  const database = await tables(capabilities);
  if (window == null) {
    const result = await database
      .prepare("UPDATE jobs SET state = 'queued', queued_at = ? WHERE id = ? AND state = 'accepted'")
      .bind(queuedAt, id)
      .run();
    return result.meta.changes > 0;
  }
  const result = await database
    .prepare(
      `UPDATE jobs SET state = 'queued', queued_at = ?
       WHERE id = ? AND state = 'accepted' AND (
         SELECT COUNT(*) FROM jobs
         WHERE kind = 'build' AND pushed_by = ? AND queued_at >= ? AND id <> ?
       ) < ?`,
    )
    .bind(queuedAt, id, window.pushedBy, window.since, id, window.perHour)
    .run();
  return result.meta.changes > 0;
}

/** `queued` → `running`: the job `id` has a slot. Answers whether the row changed. */
export async function jobRunning(capabilities: Capabilities<BindingsCapability>, id: string): Promise<boolean> {
  const result = await (
    await tables(capabilities)
  )
    .prepare("UPDATE jobs SET state = 'running' WHERE id = ? AND state = 'queued'")
    .bind(id)
    .run();
  return result.meta.changes > 0;
}

/** The step now of the job `id`, while it is `running`. */
export async function setJobStep(
  capabilities: Capabilities<BindingsCapability>,
  id: string,
  step: string,
): Promise<void> {
  await (
    await tables(capabilities)
  )
    .prepare("UPDATE jobs SET step = ? WHERE id = ? AND state = 'running'")
    .bind(step, id)
    .run();
}

/** Ends the job `id` with its result `built` (the result in R2): `passed` with its site, or the
 * state of its errors, with the step that failed. Only a job that is not ended changes. Answers
 * whether the row changed. */
export async function jobEnded(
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
      `UPDATE jobs SET state = ?, step = ?, site = ?, error = ?, ended_at = ?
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

/** The newest job of an input, whatever its state, or null. */
export async function newestJob(
  capabilities: Capabilities<BindingsCapability>,
  input: Pick<JobStart, "kind" | "repository" | "commit" | "video">,
): Promise<JobRecord | null | undefined> {
  const row = await (
    await tables(capabilities)
  )
    .prepare(
      `SELECT ${JOB_COLUMNS} FROM jobs
       WHERE kind = ? AND repository = ? AND "commit" = ? AND video IS ?
       ORDER BY n DESC LIMIT 1`,
    )
    .bind(input.kind, input.repository, input.commit, valueOrNull(input.video))
    .first<JobRecord>();
  return row;
}

/** The newest job of the input whose state is `passed`, or null. */
export async function currentJob(
  capabilities: Capabilities<BindingsCapability>,
  kind: JobKind,
  repository: string,
  commit: string,
  video?: string | null | undefined,
): Promise<JobRecord | null | undefined> {
  const row = await (
    await tables(capabilities)
  )
    .prepare(
      `SELECT ${JOB_COLUMNS} FROM jobs
       WHERE kind = ? AND repository = ? AND "commit" = ? AND video IS ? AND state = 'passed'
       ORDER BY n DESC LIMIT 1`,
    )
    .bind(kind, repository, commit, valueOrNull(video))
    .first<JobRecord>();
  return row;
}

/** Every job of the commit, newest first. */
export async function jobsOf(
  capabilities: Capabilities<BindingsCapability>,
  repository: string,
  commit: string,
): Promise<JobRecord[]> {
  const result = await (
    await tables(capabilities)
  )
    .prepare(`SELECT ${JOB_COLUMNS} FROM jobs WHERE repository = ? AND "commit" = ? ORDER BY created_at DESC, id DESC`)
    .bind(repository, commit)
    .all<JobRecord>();
  return result.results;
}

/** The jobs, newest first: of one repository when `repository` is given, of one branch when `branch` is
 * given, before `before` (the created_at of the last row of the page before) for the next page. */
export async function jobs(
  capabilities: Capabilities<BindingsCapability>,
  options: {
    readonly repository?: string | null | undefined;
    readonly branch?: string | null | undefined;
    readonly before?: string | null | undefined;
  },
): Promise<JobRecord[]> {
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
    .prepare(`SELECT ${JOB_COLUMNS} FROM jobs${clause} ORDER BY created_at DESC, id DESC LIMIT ${String(PAGE)}`)
    .bind(...values)
    .all<JobRecord>();
  return result.results;
}

/** The job with the id `id`, or null. */
export async function jobOf(
  capabilities: Capabilities<BindingsCapability>,
  id: string,
): Promise<JobRecord | null | undefined> {
  const row = await (
    await tables(capabilities)
  )
    .prepare(`SELECT ${JOB_COLUMNS} FROM jobs WHERE id = ?`)
    .bind(id)
    .first<JobRecord>();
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
