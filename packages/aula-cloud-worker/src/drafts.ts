// The names of the drafts: a row of the D1 table `drafts`, keyed by the repository and the branch
// of the draft. A draft is a branch with a name: the branch is its id in git, and the name is what
// people read (ADR 31). It is not git work, and a rename never touches a ref. Until v1 an install
// is disposable (ADR 27): the Worker makes the table on first use, with no migration. A draft
// with no row has its branch as its name: a draft that an older release made keeps working.

import type { Capabilities } from "@beff/diy";

import type { BindingsCapability } from "./capabilities.ts";

interface DraftRow {
  readonly branch: string;
  readonly name: string;
}

/** The D1 databases whose `drafts` table this isolate has made. */
const ready = new WeakMap<D1Database, Promise<void>>();

async function makeTable(capabilities: Capabilities<BindingsCapability>): Promise<void> {
  await capabilities.bindings.DB.prepare(
    "CREATE TABLE IF NOT EXISTS drafts (repository TEXT NOT NULL, branch TEXT NOT NULL, name TEXT NOT NULL, PRIMARY KEY (repository, branch))",
  ).run();
}

/** Makes the `drafts` table when it is not there yet. */
function ensureTable(capabilities: Capabilities<BindingsCapability>): Promise<void> {
  const current = ready.get(capabilities.bindings.DB);
  if (current != null) return current;
  const created = makeTable(capabilities);
  ready.set(capabilities.bindings.DB, created);
  return created;
}

/** A name as one line: line breaks become spaces, and the ends are trimmed. */
export function cleanDraftName(text: string): string {
  return text.replace(/\s*[\r\n]+\s*/g, " ").trim();
}

/** The name of the draft `branch` of `repository`, or null when it has no row. */
export async function draftName(
  capabilities: Capabilities<BindingsCapability>,
  repository: string,
  branch: string,
): Promise<string | null | undefined> {
  await ensureTable(capabilities);
  const row = await capabilities.bindings.DB.prepare("SELECT name FROM drafts WHERE repository = ? AND branch = ?")
    .bind(repository, branch)
    .first<{ readonly name: string }>();
  return row?.name;
}

/** The names of the drafts of `repository`, by branch. */
export async function draftNamesOf(
  capabilities: Capabilities<BindingsCapability>,
  repository: string,
): Promise<ReadonlyMap<string, string>> {
  await ensureTable(capabilities);
  const result = await capabilities.bindings.DB.prepare("SELECT branch, name FROM drafts WHERE repository = ?")
    .bind(repository)
    .all<DraftRow>();
  return new Map(result.results.map(({ branch, name }) => [branch, name]));
}

/** Names a new draft, unless it already has a name: a later push never replaces a rename. */
export async function nameDraft(
  capabilities: Capabilities<BindingsCapability>,
  repository: string,
  branch: string,
  name: string,
): Promise<void> {
  await ensureTable(capabilities);
  await capabilities.bindings.DB.prepare(
    "INSERT INTO drafts (repository, branch, name) VALUES (?, ?, ?) ON CONFLICT(repository, branch) DO NOTHING",
  )
    .bind(repository, branch, cleanDraftName(name))
    .run();
}

/** Changes the name of a draft, or names one that had no row. */
export async function renameDraft(
  capabilities: Capabilities<BindingsCapability>,
  repository: string,
  branch: string,
  name: string,
): Promise<void> {
  await ensureTable(capabilities);
  await capabilities.bindings.DB.prepare(
    "INSERT INTO drafts (repository, branch, name) VALUES (?, ?, ?) ON CONFLICT(repository, branch) DO UPDATE SET name = excluded.name",
  )
    .bind(repository, branch, cleanDraftName(name))
    .run();
}

/** The name that a page, `list` or Publish shows for a draft: its row, or its branch when it has
 * none. */
export async function displayDraftName(
  capabilities: Capabilities<BindingsCapability>,
  repository: string,
  branch: string,
): Promise<string> {
  const name = await draftName(capabilities, repository, branch);
  return name == null || name === "" ? branch : name;
}

/** The name that a page, `list` or Publish shows for a draft from the names of its repository. */
export const displayDraftNameOf = (names: ReadonlyMap<string, string>, branch: string): string => {
  const name = names.get(branch);
  return name == null || name === "" ? branch : name;
};
