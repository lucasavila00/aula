// The repositories in git: one repository of Artifacts for each aula repository (the folder with
// aula.json). The tools list and remote, and the git of publish (build.ts): the history of a
// commit, and the push that moves main and adds an archive ref. Drafts (branches) hold the work;
// main is the published history, and only publish moves it. Git is append-only (ADR 31): no ref
// is deleted, and a ref moves only forward.

import { fetch as fetchGit, init, isDescendent, readCommit } from "isomorphic-git";
import http from "isomorphic-git/http/web";

import { memoryFs } from "./memory-fs.ts";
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

/** The names of the repositories, sorted. */
export async function repositoryNames(artifacts: Artifacts): Promise<string[]> {
  const names: string[] = [];
  let cursor: string | null | undefined;
  do {
    const page = await artifacts.list(cursor == null ? { limit: 200 } : { limit: 200, cursor });
    names.push(...page.repos.map(({ name }) => name));
    cursor = page.cursor;
  } while (cursor != null);
  return names.toSorted((a, b) => a.localeCompare(b));
}

/** The password of a token in a git URL: the token without its "?expires=" part. */
export const password = (token: ArtifactsCreateTokenResult): string => token.plaintext.split("?expires=")[0] ?? "";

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
  url: string,
  auth: Auth,
  updates: readonly RefUpdate[],
  pack: Uint8Array | null | undefined,
): Promise<string[]> {
  const commands = updates.map(({ ref, old, next }, at) =>
    pkt(`${old ?? ZERO} ${next} ${ref}${at === 0 ? "\0report-status" : ""}\n`),
  );
  const answer = await fetch(`${url}/git-receive-pack`, {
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

/** The whole history of a commit: each commit that it has (itself too), by id. It fetches only the
 * commit and its history (a Worker has 128 MB). */
export async function historyOf(url: string, auth: Auth, commit: string): Promise<Map<string, HistoryCommit>> {
  const fs = memoryFs();
  const dir = "/root";
  await init({ fs, dir, defaultBranch: "main" });
  await fetchGit({ fs, http, dir, url, onAuth: () => auth, ref: commit, singleBranch: true, tags: false });
  const history = new Map<string, HistoryCommit>();
  const next = [commit];
  for (let oid = next.pop(); oid != null; oid = next.pop()) {
    if (history.has(oid)) continue;
    const { commit: read } = await readCommit({ fs, dir, oid });
    history.set(oid, {
      parents: read.parent,
      subject: read.message.split("\n")[0] ?? "",
      time: read.committer.timestamp,
    });
    next.push(...read.parent);
  }
  return history;
}
