// The git URL and write token of the tool remote, the clone command that puts the token in an
// Authorization header for the app's /git/ paths only and sets the person's git identity, and the
// email that the guard reads for the token.

import { expect, test } from "vitest";

import { cloneCommand, descends, headerKey, historyOf, remote, tokenEmail } from "../src/repos.ts";
import { bindingsOf } from "./capabilities.ts";

const TOKEN = "art_v2_x_secret?expires=4000000000";
const PERSON = { name: "Ana Example", email: "ana@acme.com" };

test("remote gives a plain git URL and a write token of one hour, and keeps its person's email", async () => {
  const created: [string | null | undefined, number | null | undefined][] = [];
  const stored = new Map<string, string>();
  const repo = {
    [Symbol.dispose]() {},
    createToken: async (scope?: "write" | "read" | null | undefined, ttl?: number | null | undefined) => {
      created.push([scope, ttl]);
      return { id: "id", plaintext: TOKEN, scope: "write", expiresAt: "2026-12-19T12:00:00Z" };
    },
    revokeToken: async () => true,
  };
  const fake = { get: async () => repo };
  const kv = {
    put: async (key: string, value: string) => {
      stored.set(key, value);
    },
    get: async (key: string) => stored.get(key),
  };
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a fake Artifacts binding with the methods remote uses
  const artifacts = fake as unknown as Artifacts;
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a fake KV binding with the methods remote uses
  const namespace = kv as unknown as KVNamespace;
  const capabilities = bindingsOf({ ARTIFACTS: artifacts, OAUTH_KV: namespace });
  const app = new URL("https://videos.example.com");
  expect(await remote(capabilities, app, "finance", PERSON)).toEqual({
    url: "https://videos.example.com/git/finance.git",
    token: TOKEN,
    person: PERSON,
  });
  expect(created).toEqual([["write", 3600]]);
  expect(stored.get("git-token:id")).toBe("ana@acme.com");
  expect(await tokenEmail(capabilities, `Bearer ${TOKEN}`)).toBe("ana@acme.com");
  expect(await tokenEmail(capabilities, `Basic ${btoa(`x:${TOKEN.split("?")[0]}`)}`)).toBeNull();
  expect(await tokenEmail(capabilities, "Bearer another")).toBeNull();
  expect(await tokenEmail(capabilities, null)).toBeNull();
});

test("cloneCommand puts the token in an Authorization header for the app's /git/ paths only, and sets user.name and user.email", () => {
  const app = new URL("https://videos.example.com");
  const url = "https://videos.example.com/git/finance.git";
  expect(headerKey(app)).toBe("http.https://videos.example.com/git/.extraHeader");
  expect(cloneCommand(app, { url, token: TOKEN, person: PERSON })).toBe(
    `git clone -c http.https://videos.example.com/git/.extraHeader="Authorization: Bearer ${TOKEN}" -c user.name="Ana Example" -c user.email="ana@acme.com" ${url}`,
  );
  expect(cloneCommand(app, { url, token: 'a"b$c`d\\e', person: PERSON })).toContain(
    '"Authorization: Bearer a\\"b\\$c\\`d\\\\e"',
  );
});

type Commit = {
  readonly hash: string;
  readonly treeHash: string;
  readonly message: string;
  readonly author: { readonly name: string; readonly email: string };
  readonly committer: { readonly name: string; readonly email: string };
  readonly parents: readonly string[];
  readonly authoredAt: number;
  readonly committedAt: number;
};

/** A fake Artifacts repository with these commits: `log` walks first parents, as Artifacts does,
 * and `readCommit` reads one commit. */
function graph(entries: readonly Commit[]): ArtifactsRepo {
  const commits = new Map(entries.map((commit) => [commit.hash, commit]));
  const chain = (tip: string): Commit[] => {
    const out: Commit[] = [];
    const seen = new Set<string>();
    for (let oid: string | null | undefined = tip; oid != null && !seen.has(oid); oid = commits.get(oid)?.parents[0]) {
      seen.add(oid);
      const commit = commits.get(oid);
      if (commit != null) out.push(commit);
    }
    return out;
  };
  const fake = {
    async log(options: {
      readonly ref?: string | null | undefined;
      readonly limit?: number | null | undefined;
      readonly offset?: number | null | undefined;
    }) {
      const ref = options.ref ?? "HEAD";
      const limit = options.limit ?? 50;
      const offset = options.offset ?? 0;
      return chain(ref).slice(offset, offset + limit);
    },
    async readCommit(oid: string) {
      return commits.get(oid);
    },
  };
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a fake Artifacts repo with only log and readCommit
  return fake as unknown as ArtifactsRepo;
}

const commit = (hash: string, parents: readonly string[], time: number, message: string): Commit => ({
  hash,
  treeHash: hash.repeat(2).slice(0, 40),
  message,
  author: { name: "Ana", email: "ana@acme.com" },
  committer: { name: "Ana", email: "ana@acme.com" },
  parents,
  authoredAt: time,
  committedAt: time,
});

const HISTORY = [
  commit("root", [], 1, "root"),
  commit("main", ["root"], 2, "main"),
  commit("draft", ["root"], 3, "draft"),
  commit("merge", ["draft", "main"], 4, "merge two\n\nbody"),
];

test("historyOf follows every parent, not only the first-parent chain of the log", async () => {
  const history = await historyOf(graph(HISTORY), "merge");
  expect([...history.keys()].toSorted()).toEqual(["draft", "main", "merge", "root"]);
  expect(history.get("merge")).toEqual({ parents: ["draft", "main"], subject: "merge two", time: 4 });
  expect(history.get("main")).toEqual({ parents: ["root"], subject: "main", time: 2 });
});

test("descends follows every parent and excludes the commit itself", async () => {
  const repo = graph(HISTORY);
  expect(await descends(repo, "root", "merge")).toBe(true);
  expect(await descends(repo, "main", "merge")).toBe(true);
  expect(await descends(repo, "draft", "merge")).toBe(true);
  expect(await descends(repo, "merge", "merge")).toBe(false);
  expect(await descends(repo, "merge", "main")).toBe(false);
  expect(await descends(repo, "draft", "root")).toBe(false);
});
