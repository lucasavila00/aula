// The repositories in git: one repository of Artifacts for each aula repository (the folder with
// aula.json). The tools list and remote, and the git of publish (build.ts): the history of a
// commit, and the push that moves main and adds an archive ref. Drafts (branches) hold the work;
// main is the published history, and only publish moves it. Git is append-only (ADR 31): no ref
// is deleted, and a ref moves only forward.

import type { Capabilities } from "@beff/diy";
import { once, type RunStorageCapability } from "aula-engine/run-storage";
import type { BindingsCapability, FetchCapability } from "./capabilities.ts";
import { settings } from "./env.ts";
import { concat, FLUSH, pkt } from "./pkt.ts";

/** The branch that only publish moves. */
export const MAIN = "refs/heads/main";
/** How long the token of remote works: one hour. */
const REMOTE_SECONDS = 3600;
/** How long the token of a publish works. */
export const PUBLISH_SECONDS = 600;
/** The id of no commit: the old value of a branch that a push makes. */
const ZERO = "0".repeat(40);
const REPOSITORY_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

/** Why the id of a repository is refused. */
export const REPOSITORY_RULE = "An ID has 1 to 63 letters, digits, - and _, and starts with a letter or a digit";

export const validRepository = (name: string): boolean => name.length <= 63 && REPOSITORY_NAME.test(name);

const errorCode = (error: unknown): unknown => Reflect.get(Object(error), "code");

/** The git repository of an aula repository, or null when there is none. Dispose of it (`using`). */
export async function repository(
  capabilities: Capabilities<BindingsCapability>,
  name: string,
): Promise<ArtifactsRepo | null | undefined> {
  try {
    return await capabilities.bindings.ARTIFACTS.get(name);
  } catch (error) {
    if (errorCode(error) === "NOT_FOUND") return null;
    throw error;
  }
}

/** `repository`, one time for each request. The end of the request disposes of it: a caller does not. */
export function getRepositoryMemoized(
  capabilities: Capabilities<BindingsCapability | RunStorageCapability>,
  name: string,
): Promise<ArtifactsRepo | null | undefined> {
  return once(capabilities, `repository:${name}`, () => repository(capabilities, name));
}

/** The ids of the repositories, sorted. */
export async function repositoryIds(capabilities: Capabilities<BindingsCapability>): Promise<string[]> {
  const names: string[] = [];
  let cursor: string | null | undefined;
  do {
    const page = await capabilities.bindings.ARTIFACTS.list(cursor == null ? { limit: 200 } : { limit: 200, cursor });
    names.push(...page.repos.map(({ name }) => name));
    cursor = page.cursor;
  } while (cursor != null);
  return names.toSorted((a, b) => a.localeCompare(b));
}

/** `repositoryIds`, one time for each request. */
export function getRepositoryIdsMemoized(
  capabilities: Capabilities<BindingsCapability | RunStorageCapability>,
): Promise<string[]> {
  return once(capabilities, "repository-ids", () => repositoryIds(capabilities));
}

/** The password of a token in a git URL: the token without its "?expires=" part. */
export const password = (token: ArtifactsCreateTokenResult): string => token.plaintext.split("?expires=")[0] ?? "";

/** The Artifacts repository of an aula repository; the first call makes it. */
export async function makeRepository(
  capabilities: Capabilities<BindingsCapability>,
  name: string,
): Promise<ArtifactsRepo> {
  const found = await repository(capabilities, name);
  if (found != null) return found;
  try {
    const created = await capabilities.bindings.ARTIFACTS.create(name, { setDefaultBranch: "main" });
    const repo = await capabilities.bindings.ARTIFACTS.get(name);
    await repo.revokeToken(created.token);
    return repo;
  } catch (error) {
    // Another call made it first.
    if (errorCode(error) !== "ALREADY_EXISTS") throw error;
    return capabilities.bindings.ARTIFACTS.get(name);
  }
}

/** The signed-in person: the name and the email of the person's git commits. */
export interface Person {
  readonly name: string;
  readonly email: string;
}

/** The KV key of the email of the person of a write token, by the token id. */
const TOKEN_KEY = "git-token:";
/** The KV key of the id of a write token, by a fingerprint of its secret. */
const TOKEN_INDEX_KEY = "git-token-secret:";
const encoder = new TextEncoder();

/** A fingerprint of a write token secret: the key of the lookup of its id. Artifacts does not
 * give the id of a token from its Authorization header, so the KV also maps the secret to the id. */
async function tokenFingerprint(secret: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(secret));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** The write token secret of an Authorization header `Bearer <token>`, without its "?expires="
 * part. */
function tokenSecret(authorization: string | null | undefined): string | null | undefined {
  if (authorization == null) return null;
  const token = /^Bearer\s+(.+)$/i.exec(authorization.trim())?.[1];
  if (token == null) return null;
  const secret = token.trim().split("?expires=")[0] ?? "";
  return secret === "" ? null : secret;
}

/** Keeps the email of the person of a write token in KV for the life of the token. */
async function rememberToken(
  capabilities: Capabilities<BindingsCapability>,
  token: ArtifactsCreateTokenResult,
  email: string,
): Promise<void> {
  await Promise.all([
    capabilities.bindings.OAUTH_KV.put(`${TOKEN_KEY}${token.id}`, email, { expirationTtl: REMOTE_SECONDS }),
    capabilities.bindings.OAUTH_KV.put(`${TOKEN_INDEX_KEY}${await tokenFingerprint(password(token))}`, token.id, {
      expirationTtl: REMOTE_SECONDS,
    }),
  ]);
}

/** The email of the person of the write token in an Authorization header, or null when the token
 * was not made by remote (or its record expired). */
export async function tokenEmail(
  capabilities: Capabilities<BindingsCapability>,
  authorization: string | null | undefined,
): Promise<string | null | undefined> {
  const secret = tokenSecret(authorization);
  if (secret == null) return null;
  const id = await capabilities.bindings.OAUTH_KV.get(`${TOKEN_INDEX_KEY}${await tokenFingerprint(secret)}`);
  if (id == null) return null;
  return await capabilities.bindings.OAUTH_KV.get(`${TOKEN_KEY}${id}`);
}

/** The plain git URL of a repository on the app, and a write token of one hour for its
 * Authorization header, with the person of its commits. The URL holds no token. */
export interface Remote {
  readonly url: string;
  readonly token: string;
  readonly person: Person;
}

export async function remote(
  capabilities: Capabilities<BindingsCapability>,
  name: string,
  person: Person,
): Promise<Remote> {
  const { app } = settings(capabilities.bindings);
  using repo = await makeRepository(capabilities, name);
  const token = await repo.createToken("write", REMOTE_SECONDS);
  await rememberToken(capabilities, token, person.email);
  return { url: `${app.origin}/git/${name}.git`, token: token.plaintext, person };
}

/** The git config key of the Authorization header, for the app's /git/ paths only. */
export const headerKey = (app: URL): string => `http.${app.origin}/git/.extraHeader`;

/** A value for the shell, inside double quotes. */
function doubleQuote(value: string): string {
  return `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"').replaceAll("$", "\\$").replaceAll("`", "\\`")}"`;
}

/** The command that clones `remote` with its write token in an Authorization header for the app's
 * /git/ paths only, and the git name and email of the person of the token. The URL that git stores
 * has no token. */
export function cloneCommand(app: URL, { url, token, person }: Remote): string {
  return `git clone -c ${headerKey(app)}=${doubleQuote(`Authorization: Bearer ${token}`)} -c user.name=${doubleQuote(person.name)} -c user.email=${doubleQuote(person.email)} ${url}`;
}

export interface Auth {
  readonly username: string;
  readonly password: string;
}

/** Whether `ancestor` is in the history of `commit`, strictly before it (as isomorphic-git's
 * isDescendent): the parents of `commit` and their ancestors. */
export async function descends(repo: ArtifactsRepo, ancestor: string, commit: string): Promise<boolean> {
  if (commit === ancestor) return false;
  const seen = new Set<string>([commit]);
  const stack = [commit];
  for (let oid = stack.pop(); oid != null; oid = stack.pop()) {
    const read = await repo.readCommit(oid);
    if (read == null) continue;
    for (const parent of read.parents) {
      if (parent === ancestor) return true;
      if (!seen.has(parent)) {
        seen.add(parent);
        stack.push(parent);
      }
    }
  }
  return false;
}

/** A pack with no object: the push of a commit that the repository has. */
async function emptyPack(): Promise<Uint8Array> {
  const head = Uint8Array.of(0x50, 0x41, 0x43, 0x4b, 0, 0, 0, 2, 0, 0, 0, 0);
  return concat([head, new Uint8Array(await crypto.subtle.digest("SHA-1", head))]);
}

/** One ref update of git's receive-pack: from old (null: no ref) to next. */
export interface RefUpdate {
  readonly ref: string;
  readonly old: string | null | undefined;
  readonly next: string;
}

/** Updates refs with one request of git's receive-pack, with the pack of the objects that the
 * repository does not have (an empty pack when it has them). The refs of the app only move forward
 * or are made: a push never deletes. The refs that the repository refused: a ref that is not `old`
 * any more. */
export async function pushRefs(
  capabilities: Capabilities<FetchCapability>,
  url: string,
  auth: Auth,
  updates: readonly RefUpdate[],
  pack: Uint8Array | null | undefined,
): Promise<string[]> {
  const commands = updates.map(({ ref, old, next }, at) =>
    pkt(`${old ?? ZERO} ${next} ${ref}${at === 0 ? "\0report-status" : ""}\n`),
  );
  const answer = await capabilities.http(`${url}/git-receive-pack`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${btoa(`${auth.username}:${auth.password}`)}`,
      "Content-Type": "application/x-git-receive-pack-request",
      Accept: "application/x-git-receive-pack-result",
    },
    body: concat([...commands, FLUSH, pack ?? (await emptyPack())]),
  });
  const report = await answer.text();
  if (!answer.ok) throw new Error(`Artifacts gave ${String(answer.status)} for a push: ${report}`);
  return updates.flatMap(({ ref }) => {
    if (report.includes(`ok ${ref}\n`)) return [];
    if (report.includes(`ng ${ref} `)) return [ref];
    throw new Error(`Artifacts gave no status for the push of ${ref}: ${report}`);
  });
}

/** A commit of a history: its parents, its subject and its committer time (Unix seconds). */
export interface HistoryCommit {
  readonly parents: readonly string[];
  readonly subject: string;
  readonly time: number;
}

/** The whole history of a commit: each commit that it has (itself too), by id. Each first-parent
 * chain comes in one page of `repo.log`; a merge's other parents start their own chain. It reads
 * the binding, not a git fetch: a repository whose default branch has no commit advertises no
 * HEAD, which isomorphic-git's fetch refuses. */
export async function historyOf(repo: ArtifactsRepo, commit: string): Promise<Map<string, HistoryCommit>> {
  const history = new Map<string, HistoryCommit>();
  const pending = new Set<string>([commit]);
  const limit = 1000;
  while (pending.size > 0) {
    const [ref] = pending;
    if (ref == null) break;
    pending.delete(ref);
    if (history.has(ref)) continue;
    for (let offset = 0; ; offset += limit) {
      const page = await repo.log({ ref, limit, offset });
      for (const read of page) {
        if (history.has(read.hash)) continue;
        history.set(read.hash, {
          parents: read.parents,
          subject: read.message.split("\n")[0] ?? "",
          time: read.committedAt,
        });
        for (const parent of read.parents) if (!history.has(parent)) pending.add(parent);
      }
      if (page.length < limit) break;
    }
  }
  return history;
}

/** `historyOf` of a commit, one time for each request, or null when there is no repository. */
export function getHistoryMemoized(
  capabilities: Capabilities<BindingsCapability | RunStorageCapability>,
  name: string,
  commit: string,
): Promise<Map<string, HistoryCommit> | null | undefined> {
  return once(capabilities, `history:${name}:${commit}`, async () => {
    const repo = await getRepositoryMemoized(capabilities, name);
    return repo == null ? null : historyOf(repo, commit);
  });
}
