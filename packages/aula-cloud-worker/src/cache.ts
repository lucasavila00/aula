// The cache of git (ADR 31): what the pages, `list` and the cards read of the refs and of the
// history of main, in the KV namespace CACHE, so that a page does not query git. Git is the record:
// a miss reads git and fills the cache, and git wins.
//
// | Key | Value |
// | --- | --- |
// | `ref:<repository>:<ref>` | One ref (`refs/heads/<draft>`, `refs/heads/main` or `refs/archive/…`); its metadata has the commit and the time of the push. |
// | `filled:<repository>` | The refs of the repository are in the cache. |
// | `versions:<repository>:<main>` | The versions of main at the commit `<main>`, newest first. It never changes. |
//
// Each push event (the Workflow `Build`), each Publish and each Close writes its refs.

import { type MainCommit, type Version, versionsOf } from "aula-cloud-core";
import { listServerRefs } from "isomorphic-git";
import http from "isomorphic-git/http/web";

import type { Capabilities } from "@beff/diy";
import { once, type RunStorageCapability } from "aula-engine/run-storage";

import { type BindingsCapability, isoTime, parseTime } from "./capabilities.ts";
import { password, repository as openRepository } from "./repos.ts";

const HEADS = "refs/heads/";
const ARCHIVE = "refs/archive/";
const MAIN = "main";
const ARCHIVE_NAME = /^(.+)\/(published|closed)-(\d+)$/;

/** The head of a branch (main or a draft): its commit, and the time of the push that moved it. */
export interface Head {
  readonly name: string;
  readonly commit: string;
  readonly pushed: string;
}

/** A copy of a draft in the archive: `refs/archive/<draft>/published-<version>` or
 * `refs/archive/<draft>/closed-<unix seconds>`, at the head of the draft when it was published or
 * closed. It never moves. */
export interface Archive {
  readonly draft: string;
  readonly kind: "published" | "closed";
  /** The version number of a publish, the Unix seconds of a close. */
  readonly at: number;
  readonly commit: string;
}

/** The refs of a repository: main and the drafts, and the archive. */
export interface Refs {
  readonly heads: readonly Head[];
  readonly archives: readonly Archive[];
}

interface RefMeta {
  readonly commit: string;
  readonly pushed: string;
}

const refKey = (repository: string, ref: string): string => `ref:${repository}:${ref}`;
const filledKey = (repository: string): string => `filled:${repository}`;
const versionsKey = (repository: string, main: string): string => `versions:${repository}:${main}`;

/** The archive ref of a draft: published as `version`, or closed at `seconds`. */
export const archiveRef = (draft: string, kind: Archive["kind"], at: number): string =>
  `${ARCHIVE}${draft}/${kind}-${String(at)}`;

/** The archive of a ref name, or null when it is not one. */
function archiveOf(ref: string, commit: string): Archive | null | undefined {
  if (!ref.startsWith(ARCHIVE)) return null;
  const match = ARCHIVE_NAME.exec(ref.slice(ARCHIVE.length));
  const draft = match?.[1];
  const kind = match?.[2];
  if (draft == null || (kind !== "published" && kind !== "closed")) return null;
  return { draft, kind, at: Number(match?.[3]), commit };
}

function refsFrom(entries: readonly { readonly ref: string; readonly meta: RefMeta }[]): Refs {
  const heads: Head[] = [];
  const archives: Archive[] = [];
  for (const { ref, meta } of entries) {
    if (ref.startsWith(HEADS)) heads.push({ name: ref.slice(HEADS.length), commit: meta.commit, pushed: meta.pushed });
    const archive = archiveOf(ref, meta.commit);
    if (archive != null) archives.push(archive);
  }
  return { heads: heads.toSorted((a, b) => a.name.localeCompare(b.name)), archives };
}

/** Every ref of a repository from git (main, the drafts and the archive), with a read token
 * that the call revokes. */
export async function gitRefs(repo: ArtifactsRepo): Promise<{ ref: string; oid: string }[]> {
  const token = await repo.createToken("read", 60);
  const refs = await listServerRefs({
    http,
    url: (await repo.info()).remote,
    onAuth: () => ({ username: "x", password: password(token) }),
  });
  await repo.revokeToken(token.id);
  return refs.filter(({ ref }) => ref.startsWith(HEADS) || ref.startsWith(ARCHIVE));
}

/** The refs of a repository, or null when there is no repository. */
export async function refsOf(
  capabilities: Capabilities<BindingsCapability>,
  repository: string,
): Promise<Refs | null | undefined> {
  if ((await capabilities.bindings.CACHE.get(filledKey(repository))) != null) {
    const entries: { ref: string; meta: RefMeta }[] = [];
    const prefix = refKey(repository, "");
    let cursor: string | null | undefined;
    do {
      const page = await capabilities.bindings.CACHE.list<RefMeta>(cursor == null ? { prefix } : { prefix, cursor });
      for (const key of page.keys) {
        if (key.metadata != null) entries.push({ ref: key.name.slice(prefix.length), meta: key.metadata });
      }
      cursor = page.list_complete ? null : page.cursor;
    } while (cursor != null);
    return refsFrom(entries);
  }
  using repo = await openRepository(capabilities, repository);
  if (repo == null) return null;
  const entries = await Promise.all(
    (await gitRefs(repo)).map(async ({ ref, oid }) => {
      const commit = await repo.readCommit(oid);
      const pushed = isoTime((commit?.committedAt ?? 0) * 1000);
      const meta: RefMeta = { commit: oid, pushed };
      await capabilities.bindings.CACHE.put(refKey(repository, ref), "", { metadata: meta });
      return { ref, meta };
    }),
  );
  await capabilities.bindings.CACHE.put(filledKey(repository), "");
  return refsFrom(entries);
}

/** `refsOf`, one time for each request. */
export function getRefsMemoized(
  capabilities: Capabilities<BindingsCapability | RunStorageCapability>,
  repository: string,
): Promise<Refs | null | undefined> {
  return once(capabilities, `refs:${repository}`, () => refsOf(capabilities, repository));
}

/** The commit of main in the refs of a repository, or null when it has none. */
export const mainIn = (refs: Refs | null | undefined): string | null | undefined =>
  refs?.heads.find(({ name }) => name === MAIN)?.commit;

/** The commit of main of a repository, or null when it has none. */
export async function mainOf(
  capabilities: Capabilities<BindingsCapability>,
  repository: string,
): Promise<string | null | undefined> {
  return mainIn(await refsOf(capabilities, repository));
}

/** A ref moved to `commit` (null: deleted), at `pushed` (ISO 8601). */
export async function refMoved(
  capabilities: Capabilities<BindingsCapability>,
  repository: string,
  ref: string,
  commit: string | null | undefined,
  pushed: string,
): Promise<void> {
  if (commit == null) {
    await capabilities.bindings.CACHE.delete(refKey(repository, ref));
    return;
  }
  const meta: RefMeta = { commit, pushed };
  await capabilities.bindings.CACHE.put(refKey(repository, ref), "", { metadata: meta });
}

/** Forgets every key of a repository: when it is deleted, or made again. */
export async function forgetRepository(
  capabilities: Capabilities<BindingsCapability>,
  repository: string,
): Promise<void> {
  for (const prefix of [`ref:${repository}:`, `versions:${repository}:`]) {
    let cursor: string | null | undefined;
    do {
      const page = await capabilities.bindings.CACHE.list(cursor == null ? { prefix } : { prefix, cursor });
      await Promise.all(page.keys.map(({ name }) => capabilities.bindings.CACHE.delete(name)));
      cursor = page.list_complete ? null : page.cursor;
    } while (cursor != null);
  }
  await capabilities.bindings.CACHE.delete(filledKey(repository));
}

/** The versions of main at the commit `main`, newest first (`git log --first-parent main`,
 * parsed). A commit of main that is not a version throws: only the app writes main. */
export async function versionsAt(
  capabilities: Capabilities<BindingsCapability>,
  repository: string,
  main: string | null | undefined,
): Promise<Version[]> {
  if (main == null) return [];
  const key = versionsKey(repository, main);
  // The app wrote it.
  const cached = await capabilities.bindings.CACHE.get<Version[]>(key, "json");
  if (cached != null) return cached;
  using repo = await openRepository(capabilities, repository);
  if (repo == null) return [];
  const log: MainCommit[] = [];
  const limit = 1000;
  for (let offset = 0; ; offset += limit) {
    const page = await repo.log({ ref: main, limit, offset });
    log.push(
      ...page.map(({ hash, message, committedAt }) => ({
        hash,
        message,
        date: isoTime(committedAt * 1000),
      })),
    );
    if (page.length < limit) break;
  }
  const versions = versionsOf(log);
  await capabilities.bindings.CACHE.put(key, JSON.stringify(versions));
  return versions;
}

/** Keeps the versions of main at the commit `main` (newest first): after a publish. */
export async function versionsKept(
  capabilities: Capabilities<BindingsCapability>,
  repository: string,
  main: string,
  versions: readonly Version[],
): Promise<void> {
  await capabilities.bindings.CACHE.put(versionsKey(repository, main), JSON.stringify(versions));
}

/** The versions of a repository, newest first. */
export async function versionsOfRepository(
  capabilities: Capabilities<BindingsCapability>,
  repository: string,
): Promise<Version[]> {
  return versionsAt(capabilities, repository, await mainOf(capabilities, repository));
}

/** The versions of a repository, newest first, one time for each request. */
export function getVersionsMemoized(
  capabilities: Capabilities<BindingsCapability | RunStorageCapability>,
  repository: string,
): Promise<Version[]> {
  return once(capabilities, `versions:${repository}`, async () =>
    versionsAt(capabilities, repository, mainIn(await getRefsMemoized(capabilities, repository))),
  );
}

/** The versions of a repository, newest first, from git: main and the versions at its commit.
 * For a cache miss (ADR 31: a miss reads git, and git wins), such as a version page right after
 * a publish whose ref is not visible in KV yet. Updates the cached main and the versions. */
export async function versionsFromGit(
  capabilities: Capabilities<BindingsCapability>,
  repository: string,
): Promise<Version[]> {
  using repo = await openRepository(capabilities, repository);
  if (repo == null) return [];
  const main = (await gitRefs(repo)).find(({ ref }) => ref === HEADS + MAIN)?.oid;
  if (main == null) return [];
  const commit = await repo.readCommit(main);
  const committed = (commit?.committedAt ?? 0) * 1000;
  const key = refKey(repository, HEADS + MAIN);
  const cached = await capabilities.bindings.CACHE.getWithMetadata<RefMeta>(key, "text");
  // Another publish may have moved main in the cache while this request read git: do not put an
  // older main over a newer one.
  if (cached.metadata == null || parseTime(cached.metadata.pushed) <= committed) {
    const meta: RefMeta = { commit: main, pushed: isoTime(committed) };
    await capabilities.bindings.CACHE.put(key, "", { metadata: meta });
  }
  await capabilities.bindings.CACHE.put(filledKey(repository), "");
  return await versionsAt(capabilities, repository, main);
}

/** The state of a draft: open when no archive ref is at its head; else published or closed, by
 * the newest archive ref at its head. */
export type DraftState = "open" | "published" | "closed";

export function draftState(head: Head, refs: Refs, versions: readonly Version[]): DraftState {
  const seconds = (archive: Archive): number => {
    if (archive.kind === "closed") return archive.at;
    const version = versions.find(({ number }) => number === archive.at);
    return version == null ? 0 : parseTime(version.date) / 1000;
  };
  const newest = refs.archives
    .filter(({ draft, commit }) => draft === head.name && commit === head.commit)
    .toSorted((a, b) => seconds(b) - seconds(a))[0];
  return newest?.kind ?? "open";
}
