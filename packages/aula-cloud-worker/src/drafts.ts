// The names of the drafts: a row of the D1 table `drafts`, keyed by the repository and the branch
// of the draft. A draft is a branch with a name: the branch is its id in git, and the name is what
// people read (ADR 31). It is not git work, and a rename never touches a ref. Until v1 an install
// is disposable (ADR 27): the Worker makes the table on first use, with no migration. A draft
// with no row has its branch as its name: a draft that an older release made keeps working.

interface DraftRow {
  readonly branch: string;
  readonly name: string;
}

/** The D1 databases whose `drafts` table this isolate has made. */
const ready = new WeakMap<D1Database, Promise<void>>();

async function makeTable(db: D1Database): Promise<void> {
  await db
    .prepare(
      "CREATE TABLE IF NOT EXISTS drafts (repository TEXT NOT NULL, branch TEXT NOT NULL, name TEXT NOT NULL, PRIMARY KEY (repository, branch))",
    )
    .run();
}

/** Makes the `drafts` table when it is not there yet. */
function ensureTable(db: D1Database): Promise<void> {
  const current = ready.get(db);
  if (current != null) return current;
  const created = makeTable(db);
  ready.set(db, created);
  return created;
}

/** A name as one line: line breaks become spaces, and the ends are trimmed. */
export function cleanDraftName(text: string): string {
  return text.replace(/\s*[\r\n]+\s*/g, " ").trim();
}

/** The name of the draft `branch` of `repository`, or null when it has no row. */
export async function draftName(
  db: D1Database,
  repository: string,
  branch: string,
): Promise<string | null | undefined> {
  await ensureTable(db);
  const row = await db
    .prepare("SELECT name FROM drafts WHERE repository = ? AND branch = ?")
    .bind(repository, branch)
    .first<{ readonly name: string }>();
  return row?.name;
}

/** The names of the drafts of `repository`, by branch. */
export async function draftNamesOf(db: D1Database, repository: string): Promise<ReadonlyMap<string, string>> {
  await ensureTable(db);
  const result = await db
    .prepare("SELECT branch, name FROM drafts WHERE repository = ?")
    .bind(repository)
    .all<DraftRow>();
  return new Map(result.results.map(({ branch, name }) => [branch, name]));
}

/** Names a new draft, unless it already has a name: a later push never replaces a rename. */
export async function nameDraft(db: D1Database, repository: string, branch: string, name: string): Promise<void> {
  await ensureTable(db);
  await db
    .prepare(
      "INSERT INTO drafts (repository, branch, name) VALUES (?, ?, ?) ON CONFLICT(repository, branch) DO NOTHING",
    )
    .bind(repository, branch, cleanDraftName(name))
    .run();
}

/** Changes the name of a draft, or names one that had no row. */
export async function renameDraft(db: D1Database, repository: string, branch: string, name: string): Promise<void> {
  await ensureTable(db);
  await db
    .prepare(
      "INSERT INTO drafts (repository, branch, name) VALUES (?, ?, ?) ON CONFLICT(repository, branch) DO UPDATE SET name = excluded.name",
    )
    .bind(repository, branch, cleanDraftName(name))
    .run();
}

/** The name that a page, `list` or Publish shows for a draft: its row, or its branch when it has
 * none. */
export async function displayDraftName(db: D1Database, repository: string, branch: string): Promise<string> {
  const name = await draftName(db, repository, branch);
  return name == null || name === "" ? branch : name;
}

/** The name that a page, `list` or Publish shows for a draft from the names of its repository. */
export const displayDraftNameOf = (names: ReadonlyMap<string, string>, branch: string): string => {
  const name = names.get(branch);
  return name == null || name === "" ? branch : name;
};
