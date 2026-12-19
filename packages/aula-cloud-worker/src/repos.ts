// The repositories in git: one repository of Artifacts for each aula repository (the folder with
// aula.json). The tools list and remote, and the git of publish (build.ts): whether main is in the
// history of a commit, and the push that moves main. Branches hold the work; main is the saved
// version, and only publish moves it.

import { fetch as fetchGit, init, isDescendent, listServerRefs } from "isomorphic-git";
import http from "isomorphic-git/http/web";

import { memoryFs } from "./memory-fs.ts";
import { concat, FLUSH, pkt } from "./pkt.ts";
import { archivedRepositories, headsOf } from "./records.ts";

/** The branch that only publish moves. */
export const MAIN = "refs/heads/main";
const BRANCH = "refs/heads/";
/** How long the token of remote works: one hour. */
const REMOTE_SECONDS = 3600;
/** How long the token of a publish works. */
export const PUBLISH_SECONDS = 600;
/** The id of no commit: the old value of a branch that a push makes. */
const ZERO = "0".repeat(40);
const REPOSITORY_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

/** Why a repository name is refused. */
export const REPOSITORY_RULE =
  "a repository name has 1 to 63 letters, digits, - and _, and starts with a letter or a digit";

export const validRepository = (name: string): boolean => name.length <= 63 && REPOSITORY_NAME.test(name);

const errorCode = (error: unknown): unknown => Reflect.get(Object(error), "code");

/** The git repository of an aula repository, or null when there is none. Dispose of it (`using`). */
export async function repository(artifacts: Artifacts, name: string): Promise<ArtifactsRepo | null | undefined> {
  try {
    return await artifacts.get(name);
  } catch (error) {
    if (errorCode(error) === "NOT_FOUND") return null;
    throw error;
  }
}

/** The password of a token in a git URL: the token without its "?expires=" part. */
export const password = (token: ArtifactsCreateTokenResult): string => token.plaintext.split("?expires=")[0] ?? "";

/** The branches of a repository, with a read token that the call revokes. */
export async function branches(repo: ArtifactsRepo, url: string): Promise<{ ref: string; oid: string }[]> {
  const token = await repo.createToken("read", 60);
  const refs = await listServerRefs({
    http,
    url,
    onAuth: () => ({ username: "x", password: password(token) }),
    prefix: BRANCH,
  });
  await repo.revokeToken(token.id);
  return refs;
}

/** The commit of main of a repository, or null when it does not exist. */
export async function mainOf(db: D1Database, name: string): Promise<string | null | undefined> {
  if (!validRepository(name)) return null;
  return (await headsOf(db, name)).find(({ branch }) => branch === "main")?.commit;
}

/** A branch and its commit. */
interface Branch {
  readonly name: string;
  readonly commit: string;
}

/** A repository and its branches. */
export interface Repository {
  readonly repository: string;
  readonly branches: readonly Branch[];
}

/** The repositories and their branches: the names from Artifacts and the heads from D1. */
export async function list(artifacts: Artifacts, db: D1Database): Promise<Repository[]> {
  const names: string[] = [];
  let cursor: string | null | undefined;
  do {
    const page = await artifacts.list(cursor == null ? { limit: 200 } : { limit: 200, cursor });
    names.push(...page.repos.map(({ name }) => name));
    cursor = page.cursor;
  } while (cursor != null);
  const archived = new Set(await archivedRepositories(db));
  const heads = new Map<string, { name: string; commit: string }[]>();
  for (const { repository: repoName, branch, commit } of await headsOf(db)) {
    const listed = heads.get(repoName) ?? [];
    listed.push({ name: branch, commit });
    heads.set(repoName, listed);
  }
  return names
    .filter((name) => !archived.has(name))
    .toSorted((a, b) => a.localeCompare(b))
    .map((repoName) => ({
      repository: repoName,
      branches: (heads.get(repoName) ?? []).toSorted((a, b) => a.name.localeCompare(b.name)),
    }));
}

/** The Artifacts repository of an aula repository; the first call makes it. */
export async function makeRepository(artifacts: Artifacts, name: string): Promise<ArtifactsRepo> {
  const found = await repository(artifacts, name);
  if (found != null) return found;
  try {
    const created = await artifacts.create(name, { setDefaultBranch: "main" });
    const repo = await artifacts.get(name);
    await repo.revokeToken(created.token);
    return repo;
  } catch (error) {
    // Another call made it first.
    if (errorCode(error) !== "ALREADY_EXISTS") throw error;
    return artifacts.get(name);
  }
}

/** The plain git URL of a repository on the app, and a write token of one hour for its
 * Authorization header. The URL holds no token. */
export interface Remote {
  readonly url: string;
  readonly token: string;
}

export async function remote(artifacts: Artifacts, app: URL, name: string): Promise<Remote> {
  using repo = await makeRepository(artifacts, name);
  const token = await repo.createToken("write", REMOTE_SECONDS);
  return { url: `${app.origin}/git/${name}.git`, token: token.plaintext };
}

/** The git config key of the Authorization header, for the app's /git/ paths only. */
export const headerKey = (app: URL): string => `http.${app.origin}/git/.extraHeader`;

/** A value for the shell, inside double quotes. */
function doubleQuote(value: string): string {
  return `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"').replaceAll("$", "\\$").replaceAll("`", "\\`")}"`;
}

/** The command that clones `remote` with its write token in an Authorization header for the app's
 * /git/ paths only. The URL that git stores has no token. */
export function cloneCommand(app: URL, { url, token }: Remote): string {
  return `git clone -c ${headerKey(app)}=${doubleQuote(`Authorization: Bearer ${token}`)} ${url}`;
}

export interface Auth {
  readonly username: string;
  readonly password: string;
}

/** Whether main is in the history of commit. It fetches only the commit and its history (a
 * Worker has 128 MB): when main is an ancestor of the commit, that has main too. */
export async function descends(url: string, auth: Auth, main: string, commit: string): Promise<boolean> {
  const fs = memoryFs();
  const dir = "/root";
  await init({ fs, dir, defaultBranch: "main" });
  await fetchGit({ fs, http, dir, url, onAuth: () => auth, ref: commit, singleBranch: true, tags: false });
  return isDescendent({ fs, dir, oid: commit, ancestor: main, depth: -1 });
}

/** A pack with no object: the push of a commit that the repository has. */
async function emptyPack(): Promise<Uint8Array> {
  const head = Uint8Array.of(0x50, 0x41, 0x43, 0x4b, 0, 0, 0, 2, 0, 0, 0, 0);
  return concat([head, new Uint8Array(await crypto.subtle.digest("SHA-1", head))]);
}

/** One command of git's receive-pack on `ref`, from old (null: no ref) to next (null: delete),
 * with the pack of the objects that the repository does not have. Whether the repository took it:
 * it refuses it when `ref` is not old any more. */
async function receivePack(
  url: string,
  auth: Auth,
  ref: string,
  old: string | null | undefined,
  next: string | null | undefined,
  pack: Uint8Array | null | undefined,
): Promise<boolean> {
  const command = `${old ?? ZERO} ${next ?? ZERO} ${ref}\0report-status${next == null ? " delete-refs" : ""}\n`;
  // A push that only deletes sends no pack.
  const objects = next == null ? [] : [pack ?? (await emptyPack())];
  const answer = await fetch(`${url}/git-receive-pack`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${btoa(`${auth.username}:${auth.password}`)}`,
      "Content-Type": "application/x-git-receive-pack-request",
      Accept: "application/x-git-receive-pack-result",
    },
    body: concat([pkt(command), FLUSH, ...objects]),
  });
  const report = await answer.text();
  if (!answer.ok) throw new Error(`Artifacts gave ${String(answer.status)} for the push of ${ref}: ${report}`);
  if (report.includes(`ok ${ref}`)) return true;
  if (report.includes(`ng ${ref}`)) return false;
  throw new Error(`Artifacts gave no status for the push of ${ref}: ${report}`);
}

/** Moves main from old (null: no main) to commit with one push of git's receive-pack, with the
 * pack of the objects that the repository does not have (none when it has the commit). If main is
 * not old any more, the repository refuses it. */
export async function setMain(
  url: string,
  auth: Auth,
  old: string | null | undefined,
  commit: string,
  pack: Uint8Array | null | undefined,
): Promise<{ readonly refused: string } | { readonly moved: true }> {
  return (await receivePack(url, auth, MAIN, old, commit, pack))
    ? { moved: true }
    : { refused: "main moved during publish: publish again" };
}

/** Deletes a branch (not main) of a repository, at its commit `old`: false when it moved since. */
export async function deleteBranch(repo: ArtifactsRepo, branch: string, old: string): Promise<boolean> {
  const token = await repo.createToken("write", 60);
  const auth = { username: "x", password: password(token) };
  const deleted = await receivePack((await repo.info()).remote, auth, BRANCH + branch, old, null, null);
  await repo.revokeToken(token.id);
  return deleted;
}
