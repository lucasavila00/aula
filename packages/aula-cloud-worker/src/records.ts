// The records of the builds, the publishes, the branch heads, the verdicts and the archived
// repositories in D1: the lists, the pages and the top bar of a video page read them. The videos,
// the errors, the snapshot and the diff of a build stay in R2 (`readBuild`, `readSnapshot` and
// `readDiff` of build.ts). The Worker makes the tables on first use (`tables`): an install has no
// schema step. Until aula v1 an install is disposable (ADR 27): a release changes the tables in
// place.
//
// A build row has the id `<repository>@<commit>`. It is written before the Container starts and
// updated after the build JSON goes to R2. A deployment row is written after main moves. A head
// row is written by each push (the Workflow `Build`) and each app action that moves a branch. A
// verdict row is on the head commit of a branch; the last verdict of a commit is its state. An
// archived repository row marks a repository as hidden and closed: its git repository and its
// sites stay, and deleting the row restores it.

import type { Built } from "./build.ts";

/** The state of a build. */
type BuildState = "building" | "passed" | "failed";
/** Where a publish came from. */
export type PublishVia = "mcp" | "web";
/** A person's verdict on a commit of a branch. */
export type VerdictState = "approved" | "changes";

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

/** The head of a branch: its commit, and the time of the push or the publish that moved it. */
export interface HeadRecord {
  readonly repository: string;
  readonly branch: string;
  readonly commit: string;
  readonly pushed: string;
}

/** A verdict row: the last verdict of a commit is its state. */
export interface VerdictRecord {
  readonly repository: string;
  readonly branch: string;
  readonly commit: string;
  readonly author: string;
  readonly verdict: VerdictState;
  readonly created: string;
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

/** An archived repository: who archived it, and when. */
export interface ArchivedRepository {
  readonly repository: string;
  readonly archived_by: string;
  readonly archived: string;
}

/** The id of the build of `commit` in `repository`: `<repository>@<commit>`. */
export const buildId = (repository: string, commit: string): string => `${repository}@${commit}`;

/** The lists return this many rows: the newest first. */
const PAGE = 50;

const now = (): string => new Date().toISOString();

/** The tables and their indexes. */
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS builds (
    id TEXT PRIMARY KEY,
    repository TEXT NOT NULL,
    branch TEXT NOT NULL,
    "commit" TEXT NOT NULL,
    site TEXT,
    state TEXT NOT NULL,
    step TEXT,
    started_at TEXT NOT NULL,
    ended_at TEXT
  )`,
  "CREATE INDEX IF NOT EXISTS builds_repository_started_at ON builds (repository, started_at)",
  "CREATE INDEX IF NOT EXISTS builds_started_at ON builds (started_at)",
  "CREATE INDEX IF NOT EXISTS builds_site ON builds (site)",
  `CREATE TABLE IF NOT EXISTS deployments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    repository TEXT NOT NULL,
    "commit" TEXT NOT NULL,
    build TEXT NOT NULL,
    "user" TEXT NOT NULL,
    via TEXT NOT NULL,
    at TEXT NOT NULL
  )`,
  "CREATE INDEX IF NOT EXISTS deployments_repository_at ON deployments (repository, at)",
  "CREATE INDEX IF NOT EXISTS deployments_at ON deployments (at)",
  "CREATE INDEX IF NOT EXISTS deployments_build ON deployments (build)",
  `CREATE TABLE IF NOT EXISTS verdicts (
    repository TEXT NOT NULL,
    branch TEXT NOT NULL,
    "commit" TEXT NOT NULL,
    author TEXT NOT NULL,
    verdict TEXT NOT NULL,
    created TEXT NOT NULL
  )`,
  "CREATE INDEX IF NOT EXISTS verdicts_branch ON verdicts (repository, branch, created)",
  'CREATE INDEX IF NOT EXISTS verdicts_commit ON verdicts (repository, "commit", created)',
  `CREATE TABLE IF NOT EXISTS heads (
    repository TEXT NOT NULL,
    branch TEXT NOT NULL,
    "commit" TEXT NOT NULL,
    pushed TEXT NOT NULL,
    PRIMARY KEY (repository, branch)
  )`,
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

/** The build of `commit` on `branch` of `repository` started: its row is `building`. */
export async function buildStarted(
  db: D1Database,
  build: { readonly repository: string; readonly branch: string; readonly commit: string },
): Promise<void> {
  await (
    await tables(db)
  )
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
  await (
    await tables(db)
  )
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
  await (
    await tables(db)
  )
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
  const result = await (
    await tables(db)
  )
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
  const result = await (
    await tables(db)
  )
    .prepare(
      `SELECT id, repository, "commit", build, "user" AS user, via, at FROM deployments${clause} ORDER BY at DESC, id DESC LIMIT ${String(PAGE)}`,
    )
    .bind(...values)
    .all<DeploymentRecord>();
  return result.results;
}

/** The build with the id `id`, or null. */
export async function buildOf(db: D1Database, id: string): Promise<BuildRecord | null | undefined> {
  const row = await (
    await tables(db)
  )
    .prepare(
      'SELECT id, repository, branch, "commit", site, state, step, started_at, ended_at FROM builds WHERE id = ?',
    )
    .bind(id)
    .first<BuildRecord>();
  return row;
}

/** The build of the site `site`, or null. */
export async function buildOfSite(db: D1Database, site: string): Promise<BuildRecord | null | undefined> {
  const row = await (
    await tables(db)
  )
    .prepare(
      'SELECT id, repository, branch, "commit", site, state, step, started_at, ended_at FROM builds WHERE site = ? ORDER BY started_at DESC LIMIT 1',
    )
    .bind(site)
    .first<BuildRecord>();
  return row;
}

/** The deployment with the id `id`, or null. */
export async function deploymentOf(db: D1Database, id: number): Promise<DeploymentRecord | null | undefined> {
  const row = await (
    await tables(db)
  )
    .prepare('SELECT id, repository, "commit", build, "user" AS user, via, at FROM deployments WHERE id = ?')
    .bind(id)
    .first<DeploymentRecord>();
  return row;
}

/** The deployment of the build `build`, or null. */
export async function deploymentOfBuild(db: D1Database, build: string): Promise<DeploymentRecord | null | undefined> {
  const row = await (
    await tables(db)
  )
    .prepare(
      'SELECT id, repository, "commit", build, "user" AS user, via, at FROM deployments WHERE build = ? ORDER BY id DESC LIMIT 1',
    )
    .bind(build)
    .first<DeploymentRecord>();
  return row;
}

/** Records a verdict on the head commit of a branch: the last verdict of a commit is its state. */
export async function verdictAdded(
  db: D1Database,
  verdict: {
    readonly repository: string;
    readonly branch: string;
    readonly commit: string;
    readonly author: string;
    readonly verdict: VerdictState;
  },
): Promise<void> {
  await (
    await tables(db)
  )
    .prepare('INSERT INTO verdicts (repository, branch, "commit", author, verdict, created) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(verdict.repository, verdict.branch, verdict.commit, verdict.author, verdict.verdict, now())
    .run();
}

/** The last verdict of `commit` on `branch` of `repository`, or null when it has none. */
export async function verdictOf(
  db: D1Database,
  repository: string,
  branch: string,
  commit: string,
): Promise<VerdictRecord | null | undefined> {
  const row = await (
    await tables(db)
  )
    .prepare(
      'SELECT repository, branch, "commit", author, verdict, created FROM verdicts WHERE repository = ? AND branch = ? AND "commit" = ? ORDER BY created DESC, rowid DESC LIMIT 1',
    )
    .bind(repository, branch, commit)
    .first<VerdictRecord>();
  return row;
}

/** The last verdict of `commit` in `repository`, on any branch, or null when it has none. */
export async function verdictOfCommit(
  db: D1Database,
  repository: string,
  commit: string,
): Promise<VerdictRecord | null | undefined> {
  const row = await (
    await tables(db)
  )
    .prepare(
      `SELECT verdicts.repository, verdicts.branch, verdicts."commit", verdicts.author, verdicts.verdict, verdicts.created
       FROM verdicts JOIN heads
         ON heads.repository = verdicts.repository AND heads.branch = verdicts.branch AND heads."commit" = verdicts."commit"
       WHERE verdicts.repository = ? AND verdicts."commit" = ?
       ORDER BY verdicts.created DESC, verdicts.rowid DESC LIMIT 1`,
    )
    .bind(repository, commit)
    .first<VerdictRecord>();
  return row;
}

/** The last verdict of `branch` of `repository`, on any commit, or null when it has none. */
export async function lastVerdictOfBranch(
  db: D1Database,
  repository: string,
  branch: string,
): Promise<VerdictRecord | null | undefined> {
  const row = await (
    await tables(db)
  )
    .prepare(
      'SELECT repository, branch, "commit", author, verdict, created FROM verdicts WHERE repository = ? AND branch = ? ORDER BY created DESC, rowid DESC LIMIT 1',
    )
    .bind(repository, branch)
    .first<VerdictRecord>();
  return row;
}

/** Deletes the verdicts of a branch: when the branch is deleted. */
export async function verdictsOfBranchDeleted(db: D1Database, repository: string, branch: string): Promise<void> {
  await (
    await tables(db)
  )
    .prepare("DELETE FROM verdicts WHERE repository = ? AND branch = ?")
    .bind(repository, branch)
    .run();
}

/** Deletes the verdicts of a commit and of the branches that publish moved: when a branch is
 * published. */
export async function verdictsOfPublishDeleted(
  db: D1Database,
  repository: string,
  commit: string,
  branches: readonly string[],
): Promise<void> {
  const database = await tables(db);
  await database.batch([
    database.prepare('DELETE FROM verdicts WHERE repository = ? AND "commit" = ?').bind(repository, commit),
    ...branches.map((branch) =>
      database.prepare("DELETE FROM verdicts WHERE repository = ? AND branch = ?").bind(repository, branch),
    ),
  ]);
}

/** The heads of `repository`, by branch; or of every repository when `repository` is absent, by
 * repository then branch. */
export async function headsOf(db: D1Database, repository?: string | null | undefined): Promise<HeadRecord[]> {
  const database = await tables(db);
  const query =
    repository == null
      ? database.prepare('SELECT repository, branch, "commit", pushed FROM heads ORDER BY repository, branch')
      : database
          .prepare('SELECT repository, branch, "commit", pushed FROM heads WHERE repository = ? ORDER BY branch')
          .bind(repository);
  const result = await query.all<HeadRecord>();
  return result.results;
}

/** Writes the head of a branch: the push or the app action that moved it. */
export async function setHead(
  db: D1Database,
  head: {
    readonly repository: string;
    readonly branch: string;
    readonly commit: string;
    readonly pushed?: string | null | undefined;
  },
): Promise<void> {
  await (
    await tables(db)
  )
    .prepare(
      `INSERT INTO heads (repository, branch, "commit", pushed) VALUES (?, ?, ?, ?)
       ON CONFLICT(repository, branch) DO UPDATE SET "commit" = excluded."commit", pushed = excluded.pushed`,
    )
    .bind(head.repository, head.branch, head.commit, head.pushed ?? now())
    .run();
}

/** Deletes a branch head, or every head of a repository when `branch` is absent. */
export async function deleteHead(
  db: D1Database,
  repository: string,
  branch?: string | null | undefined,
): Promise<void> {
  const database = await tables(db);
  if (branch == null) {
    await database.prepare("DELETE FROM heads WHERE repository = ?").bind(repository).run();
    return;
  }
  await database.prepare("DELETE FROM heads WHERE repository = ? AND branch = ?").bind(repository, branch).run();
}

/** Deletes the verdicts of a repository: when the repository is deleted. */
export async function verdictsOfRepositoryDeleted(db: D1Database, repository: string): Promise<void> {
  await (await tables(db)).prepare("DELETE FROM verdicts WHERE repository = ?").bind(repository).run();
}

/** Archives a repository: its pages and links give 404, and pushes and publishes are refused. The
 * git repository in Artifacts and the sites in R2 stay. Deleting its row restores it. */
export async function archiveRepository(db: D1Database, repository: string, archivedBy: string): Promise<void> {
  await (
    await tables(db)
  )
    .prepare(
      `INSERT INTO archived_repositories (repository, archived_by, archived) VALUES (?, ?, ?)
       ON CONFLICT(repository) DO UPDATE SET archived_by = excluded.archived_by, archived = excluded.archived`,
    )
    .bind(repository, archivedBy, now())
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
