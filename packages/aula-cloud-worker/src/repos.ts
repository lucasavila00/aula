// The roots in git: one repository of Artifacts for each root (the folder with aula.json). The
// tools list and remote, and the git of publish (build.ts): whether main is in the history of a
// commit, and the push that moves main. Branches hold the work; main is the saved version, and only
// publish moves it.

import { fetch as fetchGit, init, isDescendent, listServerRefs } from "isomorphic-git";
import http from "isomorphic-git/http/web";

import { memoryFs } from "./memory-fs.ts";
import { concat, FLUSH, pkt } from "./pkt.ts";

/** The branch that only publish moves. */
export const MAIN = "refs/heads/main";
const BRANCH = "refs/heads/";
/** How long the token of remote works: one hour. */
const REMOTE_SECONDS = 3600;
/** How long the token of a publish works. */
export const PUBLISH_SECONDS = 600;
/** The id of no commit: the old value of a branch that a push makes. */
const ZERO = "0".repeat(40);
const ROOT_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

/** Why a root name is refused. */
export const ROOT_RULE = "a root name has 1 to 63 letters, digits, - and _, and starts with a letter or a digit";

export const validRoot = (root: string): boolean => root.length <= 63 && ROOT_NAME.test(root);

const errorCode = (error: unknown): unknown => Reflect.get(Object(error), "code");

/** The repository of a root, or null when there is none. Dispose of it (`using`). */
export async function repository(artifacts: Artifacts, root: string): Promise<ArtifactsRepo | null | undefined> {
  try {
    return await artifacts.get(root);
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

/** The commit of main of a root, or null when the root or its main does not exist. */
export async function mainOf(artifacts: Artifacts, root: string): Promise<string | null | undefined> {
  if (!validRoot(root)) return null;
  using repo = await repository(artifacts, root);
  if (repo == null) return null;
  return (await branches(repo, (await repo.info()).remote)).find(({ ref }) => ref === MAIN)?.oid;
}

/** A branch and its commit. */
interface Branch {
  readonly name: string;
  readonly commit: string;
}

/** A root and its branches. */
export interface Root {
  readonly root: string;
  readonly branches: readonly Branch[];
}

/** The roots and their branches. */
export async function list(artifacts: Artifacts): Promise<Root[]> {
  const roots: Root[] = [];
  let cursor: string | null | undefined;
  do {
    const page = await artifacts.list(cursor == null ? { limit: 200 } : { limit: 200, cursor });
    for (const { name } of page.repos) {
      using repo = await artifacts.get(name);
      const refs = await branches(repo, (await repo.info()).remote);
      const named = refs.map(({ ref, oid }) => ({ name: ref.slice(BRANCH.length), commit: oid }));
      roots.push({ root: name, branches: named.toSorted((a, b) => a.name.localeCompare(b.name)) });
    }
    cursor = page.cursor;
  } while (cursor != null);
  return roots;
}

/** The repository of a root; the first call makes it. */
async function makeRepository(artifacts: Artifacts, root: string): Promise<ArtifactsRepo> {
  const found = await repository(artifacts, root);
  if (found != null) return found;
  try {
    const created = await artifacts.create(root, { setDefaultBranch: "main" });
    const repo = await artifacts.get(root);
    await repo.revokeToken(created.token);
    return repo;
  } catch (error) {
    // Another call made it first.
    if (errorCode(error) !== "ALREADY_EXISTS") throw error;
    return artifacts.get(root);
  }
}

/** The git URL of a root on the app, with a write token of one hour. */
export async function remote(artifacts: Artifacts, app: URL, root: string): Promise<string> {
  using repo = await makeRepository(artifacts, root);
  const token = await repo.createToken("write", REMOTE_SECONDS);
  return `${app.protocol}//x:${password(token)}@${app.host}/git/${root}.git`;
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
  const command = `${old ?? ZERO} ${commit} ${MAIN}\0report-status\n`;
  const answer = await fetch(`${url}/git-receive-pack`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${btoa(`${auth.username}:${auth.password}`)}`,
      "Content-Type": "application/x-git-receive-pack-request",
      Accept: "application/x-git-receive-pack-result",
    },
    body: concat([pkt(command), FLUSH, pack ?? (await emptyPack())]),
  });
  const report = await answer.text();
  if (!answer.ok) throw new Error(`Artifacts gave ${String(answer.status)} for the push of main: ${report}`);
  if (report.includes(`ok ${MAIN}`)) return { moved: true };
  if (report.includes(`ng ${MAIN}`)) return { refused: "main moved during publish: publish again" };
  throw new Error(`Artifacts gave no status for the push of main: ${report}`);
}
