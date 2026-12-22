// The records of the builds and the archived repositories in D1: the lists, the pages and the top bar of
// a video page read them. The result of a build stays in R2 (results.ts). The history of a repository is
// main in git, not here (ADR 31; cache.ts). The migration files of `@beff/aula-cloud` make the
// tables (ADR 42).
//
// A build is one row, with the id `<project>@<commit>/<n>`, where `n` counts from 1 for each commit. The
// newest build that passed is the current build of its commit: its site is the link of the commit.
//
// The states of a build (ADR 39): `accepted` → `queued` → `running` → `passed`, `failed`, `refused` or
// `stopped`. Only the Durable Object `Builder` of a build writes its row (build-owner.ts), but the row of
// a publish, which the Publisher inserts `passed`. Each write of a state is one
// `UPDATE … WHERE id = ? AND state = <from>`: a write from another state changes no row, so an ended
// build never changes. An archived repository row marks a repository as hidden and closed: its git
// repository and its sites stay, and deleting the row restores it.

import type { Capabilities } from "@beff/diy";
import type { BuildState } from "aula-cloud-core";
import { once, type RunStorageCapability } from "aula-engine/run-storage";
import { type BindingsCapability, type WallClockCapability, isoTime } from "./capabilities.ts";

/** The states of a build that is not ended, as SQL. */
const ACTIVE = "('accepted', 'queued', 'running')";

/** The commit that a build builds, and who started it. */
export interface BuildInput {
  readonly repository: string;
  readonly branch: string;
  readonly commit: string;
  /** The email of the person who pushed or retried; null for a publish. */
  readonly pushedBy: string | null | undefined;
}

/** A row of `builds`. */
export interface BuildRecord {
  readonly id: string;
  readonly repository: string;
  readonly branch: string;
  readonly commit: string;
  /** 1 for the first build of the commit, then one more for each retry. */
  readonly n: number;
  readonly state: BuildState;
  /** What a running build does now, or did when it failed or stopped. */
  readonly step: string | null | undefined;
  /** The site of a passed build: the link of the commit. */
  readonly site: string | null | undefined;
  /** The first line of the error of a build that did not pass. */
  readonly error: string | null | undefined;
  readonly pushed_by: string | null | undefined;
  readonly created_at: string;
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

/** The first line of an error, as the list line of an older build keeps it. */
const firstLine = (text: string): string => text.split("\n")[0] ?? "";

/** A value that SQL or a record stores as null when it is absent. */
const valueOrNull = <T>(value: T | null | undefined): T | null | undefined => (value == null ? null : value);

/** How many builds of `pushedBy` started (were queued) in the hour from `since`, and the time of the
 * oldest. `except` leaves out one build (the build that asks if it may start). */
export async function buildsSince(
  capabilities: Capabilities<BindingsCapability>,
  pushedBy: string,
  since: string,
  except: string,
): Promise<{ readonly count: number; readonly oldest: string | null | undefined }> {
  const row = await capabilities.bindings.DB.prepare(
    `SELECT COUNT(*) AS count, MIN(queued_at) AS oldest FROM builds
       WHERE pushed_by = ? AND queued_at >= ? AND id <> ?`,
  )
    .bind(pushedBy, since, except)
    .first<{ readonly count: number; readonly oldest: string | null | undefined }>();
  return { count: row?.count ?? 0, oldest: row?.oldest };
}

/** Whether a build is not ended: a new build of its commit may not start yet. */
export const buildIsActive = (row: Pick<BuildRecord, "state">): boolean =>
  row.state === "accepted" || row.state === "queued" || row.state === "running";

/** The id of the build `n` of a commit. */
export const buildIdOf = ({ repository, commit }: Pick<BuildInput, "repository" | "commit">, n: number): string =>
  `${repository}@${commit}/${String(n)}`;

/** Inserts the build `n` of a commit as `accepted`, only when `n` is the next number of the commit and
 * each build of the commit is ended: `n` = 1 for a commit with no build (a push), or one more than the
 * newest build (a retry). Answers whether it inserted the row. */
export async function acceptBuild(
  capabilities: Capabilities<BindingsCapability>,
  input: BuildInput,
  n: number,
  createdAt: string,
): Promise<boolean> {
  const { repository, branch, commit, pushedBy } = input;
  const result = await capabilities.bindings.DB.prepare(
    `INSERT INTO builds (id, repository, branch, "commit", n, state, pushed_by, created_at)
       SELECT ?, ?, ?, ?, ?, 'accepted', ?, ?
       WHERE (SELECT COALESCE(MAX(n), 0) FROM builds WHERE repository = ? AND "commit" = ?) = ?
         AND NOT EXISTS (SELECT 1 FROM builds WHERE repository = ? AND "commit" = ? AND state IN ${ACTIVE})
       ON CONFLICT DO NOTHING`,
  )
    .bind(
      buildIdOf(input, n),
      repository,
      branch,
      commit,
      n,
      valueOrNull(pushedBy),
      createdAt,
      repository,
      commit,
      n - 1,
      repository,
      commit,
    )
    .run();
  return result.meta.changes > 0;
}

/** Inserts the build of the squash commit of a publish: `passed`, with the site of the draft. */
export async function insertPublished(
  capabilities: Capabilities<BindingsCapability>,
  input: BuildInput,
  at: string,
  site: string,
): Promise<void> {
  await capabilities.bindings.DB.prepare(
    `INSERT INTO builds (id, repository, branch, "commit", n, state, site, created_at, queued_at, ended_at)
       VALUES (?, ?, ?, ?, 1, 'passed', ?, ?, ?, ?)`,
  )
    .bind(buildIdOf(input, 1), input.repository, input.branch, input.commit, site, at, at, at)
    .run();
}

/** `accepted` → `queued`: the run of the build `id` took it at `queuedAt`. With `window`, only while
 * fewer than `window.perHour` builds of `window.pushedBy` were queued since `window.since`. Answers
 * whether the row changed. */
export async function queueBuild(
  capabilities: Capabilities<BindingsCapability>,
  id: string,
  queuedAt: string,
  window: { readonly pushedBy: string; readonly since: string; readonly perHour: number } | null | undefined,
): Promise<boolean> {
  const database = capabilities.bindings.DB;
  const queue = "UPDATE builds SET state = 'queued', queued_at = ? WHERE id = ? AND state = 'accepted'";
  const statement =
    window == null
      ? database.prepare(queue).bind(queuedAt, id)
      : database
          .prepare(`${queue} AND (SELECT COUNT(*) FROM builds WHERE pushed_by = ? AND queued_at >= ? AND id <> ?) < ?`)
          .bind(queuedAt, id, window.pushedBy, window.since, id, window.perHour);
  return (await statement.run()).meta.changes > 0;
}

/** `queued` → `running`: the build `id` has a slot. Answers whether the row changed. */
export async function buildRunning(capabilities: Capabilities<BindingsCapability>, id: string): Promise<boolean> {
  const result = await capabilities.bindings.DB.prepare(
    "UPDATE builds SET state = 'running' WHERE id = ? AND state = 'queued'",
  )
    .bind(id)
    .run();
  return result.meta.changes > 0;
}

/** The running build `id` starts `step`. */
export async function stepStarted(
  capabilities: Capabilities<BindingsCapability>,
  id: string,
  step: string,
): Promise<void> {
  await capabilities.bindings.DB.prepare("UPDATE builds SET step = ? WHERE id = ? AND state = 'running'")
    .bind(step, id)
    .run();
}

/** Ends the build `id` as its result says: `passed` with its site, or the state and the first line of
 * the errors. Only a build that is not ended changes. Answers whether the row changed. */
export async function buildEnded(
  capabilities: Capabilities<WallClockCapability | BindingsCapability>,
  id: string,
  end:
    | { readonly state: "passed"; readonly site: string }
    | { readonly state: "failed" | "refused" | "stopped"; readonly errors: string },
): Promise<boolean> {
  const at = isoTime(capabilities.clock.wall());
  const database = capabilities.bindings.DB;
  const statement =
    end.state === "passed"
      ? database
          .prepare(
            `UPDATE builds SET state = 'passed', step = NULL, site = ?, ended_at = ? WHERE id = ? AND state IN ${ACTIVE}`,
          )
          .bind(end.site, at, id)
      : database
          .prepare(`UPDATE builds SET state = ?, error = ?, ended_at = ? WHERE id = ? AND state IN ${ACTIVE}`)
          .bind(end.state, firstLine(end.errors), at, id);
  return (await statement.run()).meta.changes > 0;
}

/** The newest build of a commit, whatever its state, or null. */
export async function newestBuild(
  capabilities: Capabilities<BindingsCapability>,
  repository: string,
  commit: string,
): Promise<BuildRecord | null | undefined> {
  return await capabilities.bindings.DB.prepare(
    `SELECT * FROM builds WHERE repository = ? AND "commit" = ? ORDER BY n DESC LIMIT 1`,
  )
    .bind(repository, commit)
    .first<BuildRecord>();
}

/** The newest build of a draft whose state is `passed`, of any of its commits, or null. */
export async function newestPassedOfBranch(
  capabilities: Capabilities<BindingsCapability>,
  repository: string,
  branch: string,
): Promise<BuildRecord | null | undefined> {
  return await capabilities.bindings.DB.prepare(
    `SELECT * FROM builds WHERE repository = ? AND branch = ? AND state = 'passed'
       ORDER BY created_at DESC, n DESC LIMIT 1`,
  )
    .bind(repository, branch)
    .first<BuildRecord>();
}

/** The builds of one commit, newest first. */
const BUILDS_OF_COMMIT = `SELECT * FROM builds WHERE repository = ? AND "commit" = ? ORDER BY created_at DESC, id DESC`;

/** Every build of the commit, newest first. */
export async function buildsOf(
  capabilities: Capabilities<BindingsCapability>,
  repository: string,
  commit: string,
): Promise<BuildRecord[]> {
  const result = await capabilities.bindings.DB.prepare(BUILDS_OF_COMMIT).bind(repository, commit).all<BuildRecord>();
  return result.results;
}

/** `buildsOf`, one time for each request. */
export function getBuildsMemoized(
  capabilities: Capabilities<BindingsCapability | RunStorageCapability>,
  repository: string,
  commit: string,
): Promise<BuildRecord[]> {
  return once(capabilities, `builds:${repository}:${commit}`, () => buildsOf(capabilities, repository, commit));
}

/** Every build of each commit of `commits`, in the order of `commits`: one request to D1. */
export async function buildsOfCommits(
  capabilities: Capabilities<BindingsCapability>,
  commits: readonly { readonly repository: string; readonly commit: string }[],
): Promise<BuildRecord[][]> {
  if (commits.length === 0) return [];
  const results = await capabilities.bindings.DB.batch<BuildRecord>(
    commits.map(({ repository, commit }) =>
      capabilities.bindings.DB.prepare(BUILDS_OF_COMMIT).bind(repository, commit),
    ),
  );
  return results.map((result) => result.results);
}

/** The newest build that passed, of the builds of one commit, or null. */
export const currentOf = (builds: readonly BuildRecord[]): BuildRecord | null | undefined =>
  builds.filter((row) => row.state === "passed").toSorted((a, b) => b.n - a.n)[0];

/** The newest build of the commit that passed, or null. */
export async function currentBuild(
  capabilities: Capabilities<BindingsCapability>,
  repository: string,
  commit: string,
): Promise<BuildRecord | null | undefined> {
  return currentOf(await buildsOf(capabilities, repository, commit));
}

/** The builds, newest first: of one repository when `repository` is given, of one branch when `branch` is
 * given, before `before` (the created_at of the last row of the page before) for the next page. */
export async function listBuilds(
  capabilities: Capabilities<BindingsCapability>,
  options: {
    readonly repository?: string | null | undefined;
    readonly branch?: string | null | undefined;
    readonly before?: string | null | undefined;
  },
): Promise<BuildRecord[]> {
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
  const result = await capabilities.bindings.DB.prepare(
    `SELECT * FROM builds${clause} ORDER BY created_at DESC, id DESC LIMIT ${String(PAGE)}`,
  )
    .bind(...values)
    .all<BuildRecord>();
  return result.results;
}

/** The build with the id `id`, or null. */
export async function buildOf(
  capabilities: Capabilities<BindingsCapability>,
  id: string,
): Promise<BuildRecord | null | undefined> {
  const row = await capabilities.bindings.DB.prepare(`SELECT * FROM builds WHERE id = ?`).bind(id).first<BuildRecord>();
  return row;
}

/** Archives a repository: its pages and links give 404, and pushes and publishes are refused. The
 * git repository in Artifacts and the sites in R2 stay. Deleting its row restores it. */
export async function archiveRepository(
  capabilities: Capabilities<WallClockCapability | BindingsCapability>,
  repository: string,
  archivedBy: string,
): Promise<void> {
  await capabilities.bindings.DB.prepare(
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
  return capabilities.bindings.DB.prepare(
    "SELECT repository, archived_by, archived_at FROM archived_repositories WHERE repository = ?",
  )
    .bind(repository)
    .first<ArchivedRepository>();
}

/** The names of the archived repositories. */
export async function archivedRepositories(capabilities: Capabilities<BindingsCapability>): Promise<string[]> {
  const result = await capabilities.bindings.DB.prepare(
    "SELECT repository FROM archived_repositories ORDER BY repository",
  ).all<{ readonly repository: string }>();
  return result.results.map(({ repository }) => repository);
}

/** `archivedRepositories`, one time for each request. */
export function getArchivedRepositoriesMemoized(
  capabilities: Capabilities<BindingsCapability | RunStorageCapability>,
): Promise<string[]> {
  return once(capabilities, "archived-repositories", () => archivedRepositories(capabilities));
}

/** The id of a passed build with the site `site`, or null: a publish shares the site of its draft, and
 * the results of the two are the same. */
export async function buildOfSite(
  capabilities: Capabilities<BindingsCapability>,
  site: string,
): Promise<string | null | undefined> {
  const row = await capabilities.bindings.DB.prepare(
    "SELECT id FROM builds WHERE site = ? AND state = 'passed' LIMIT 1",
  )
    .bind(site)
    .first<{ readonly id: string }>();
  return row?.id;
}
