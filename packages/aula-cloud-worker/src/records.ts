// The records of the builds and of the publishes in D1 (migrations/0001_schema.sql of
// @beff/aula-cloud): the lists of the web app and the top bar of a video page read them. The
// videos and the errors of a build stay in R2 (`readBuild` of build.ts).
//
// A build row has the id `<repository>@<commit>`. It is written before the Container starts and
// updated after the build JSON goes to R2. A deployment row is written after main moves.

import type { Built } from "./build.ts";

/** The state of a build. */
type BuildState = "building" | "passed" | "failed";
/** Where a publish came from. */
export type PublishVia = "mcp" | "web";

/** A build row. */
export interface BuildRecord {
  readonly id: string;
  readonly repository: string;
  readonly branch: string;
  readonly commit: string;
  readonly site: string | null | undefined;
  readonly state: BuildState;
  readonly step: string | null | undefined;
  readonly started_at: string;
  readonly ended_at: string | null | undefined;
}

/** A deployment row. */
export interface DeploymentRecord {
  readonly id: number;
  readonly repository: string;
  readonly commit: string;
  readonly build: string;
  readonly user: string;
  readonly via: PublishVia;
  readonly at: string;
}

/** The id of the build of `commit` in `repository`: `<repository>@<commit>`. */
export const buildId = (repository: string, commit: string): string => `${repository}@${commit}`;

/** The lists return this many rows: the newest first. */
const PAGE = 50;

const now = (): string => new Date().toISOString();

/** The build of `commit` on `branch` of `repository` started: its row is `building`. */
export async function buildStarted(
  db: D1Database,
  build: { readonly repository: string; readonly branch: string; readonly commit: string },
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO builds (id, repository, branch, "commit", site, state, step, started_at, ended_at)
       VALUES (?, ?, ?, ?, NULL, 'building', NULL, ?, NULL)
       ON CONFLICT(id) DO UPDATE SET
         repository = excluded.repository,
         branch = excluded.branch,
         "commit" = excluded."commit",
         site = NULL,
         state = 'building',
         step = NULL,
         started_at = excluded.started_at,
         ended_at = NULL`,
    )
    .bind(buildId(build.repository, build.commit), build.repository, build.branch, build.commit, now())
    .run();
}

/** The build ended: `passed` with its site, or `failed` with the step that failed. */
export async function buildEnded(
  db: D1Database,
  repository: string,
  commit: string,
  built: Built,
  step: string | null | undefined,
): Promise<void> {
  const state: BuildState = "errors" in built ? "failed" : "passed";
  const site = "errors" in built ? null : built.site;
  const failedAt = step == null ? null : step;
  await db
    .prepare("UPDATE builds SET state = ?, step = ?, site = ?, ended_at = ? WHERE id = ?")
    .bind(state, failedAt, site, now(), buildId(repository, commit))
    .run();
}

/** A publish that moved main to `commit`, whose build is `build`. */
export async function deployed(
  db: D1Database,
  deployment: {
    readonly repository: string;
    readonly commit: string;
    readonly build: string;
    readonly user: string;
    readonly via: PublishVia;
  },
): Promise<void> {
  await db
    .prepare('INSERT INTO deployments (repository, "commit", build, "user", via, at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(deployment.repository, deployment.commit, deployment.build, deployment.user, deployment.via, now())
    .run();
}

/** The builds, newest first: of one repository when `repository` is given, before `before` (the
 * started_at of the last row of the page before) for the next page. */
export async function builds(
  db: D1Database,
  options: { readonly repository?: string | null | undefined; readonly before?: string | null | undefined },
): Promise<BuildRecord[]> {
  const where: string[] = [];
  const values: unknown[] = [];
  if (options.repository != null) {
    where.push("repository = ?");
    values.push(options.repository);
  }
  if (options.before != null) {
    where.push("started_at < ?");
    values.push(options.before);
  }
  const clause = where.length === 0 ? "" : ` WHERE ${where.join(" AND ")}`;
  const result = await db
    .prepare(
      `SELECT id, repository, branch, "commit", site, state, step, started_at, ended_at FROM builds${clause} ORDER BY started_at DESC, id DESC LIMIT ${String(PAGE)}`,
    )
    .bind(...values)
    .all<BuildRecord>();
  return result.results;
}

/** The deployments, newest first: of one repository when `repository` is given, before `before`
 * (the id of the last row of the page before) for the next page. */
export async function deployments(
  db: D1Database,
  options: { readonly repository?: string | null | undefined; readonly before?: number | null | undefined },
): Promise<DeploymentRecord[]> {
  const where: string[] = [];
  const values: unknown[] = [];
  if (options.repository != null) {
    where.push("repository = ?");
    values.push(options.repository);
  }
  if (options.before != null) {
    where.push("id < ?");
    values.push(options.before);
  }
  const clause = where.length === 0 ? "" : ` WHERE ${where.join(" AND ")}`;
  const result = await db
    .prepare(
      `SELECT id, repository, "commit", build, "user" AS user, via, at FROM deployments${clause} ORDER BY at DESC, id DESC LIMIT ${String(PAGE)}`,
    )
    .bind(...values)
    .all<DeploymentRecord>();
  return result.results;
}

/** The build with the id `id`, or null. */
export async function buildOf(db: D1Database, id: string): Promise<BuildRecord | null | undefined> {
  const row = await db
    .prepare(
      'SELECT id, repository, branch, "commit", site, state, step, started_at, ended_at FROM builds WHERE id = ?',
    )
    .bind(id)
    .first<BuildRecord>();
  return row;
}

/** The build of the site `site`, or null. */
export async function buildOfSite(db: D1Database, site: string): Promise<BuildRecord | null | undefined> {
  const row = await db
    .prepare(
      'SELECT id, repository, branch, "commit", site, state, step, started_at, ended_at FROM builds WHERE site = ? ORDER BY started_at DESC LIMIT 1',
    )
    .bind(site)
    .first<BuildRecord>();
  return row;
}

/** The deployment with the id `id`, or null. */
export async function deploymentOf(db: D1Database, id: number): Promise<DeploymentRecord | null | undefined> {
  const row = await db
    .prepare('SELECT id, repository, "commit", build, "user" AS user, via, at FROM deployments WHERE id = ?')
    .bind(id)
    .first<DeploymentRecord>();
  return row;
}

/** The deployment of the build `build`, or null. */
export async function deploymentOfBuild(db: D1Database, build: string): Promise<DeploymentRecord | null | undefined> {
  const row = await db
    .prepare(
      'SELECT id, repository, "commit", build, "user" AS user, via, at FROM deployments WHERE build = ? ORDER BY id DESC LIMIT 1',
    )
    .bind(build)
    .first<DeploymentRecord>();
  return row;
}
