// The git URL and write token of the tool remote, the clone command that puts the token in an
// Authorization header for the app's /git/ paths only and sets the person's git identity, and the
// email that the guard reads for the token.

import { expect, test } from "vitest";

import { cloneCommand, headerKey, remote, tokenEmail } from "../src/repos.ts";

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
  const app = new URL("https://videos.example.com");
  expect(await remote(artifacts, namespace, app, "finance", PERSON)).toEqual({
    url: "https://videos.example.com/git/finance.git",
    token: TOKEN,
    person: PERSON,
  });
  expect(created).toEqual([["write", 3600]]);
  expect(stored.get("git-token:id")).toBe("ana@acme.com");
  expect(await tokenEmail(namespace, `Bearer ${TOKEN}`)).toBe("ana@acme.com");
  expect(await tokenEmail(namespace, `Basic ${btoa(`x:${TOKEN.split("?")[0]}`)}`)).toBe("ana@acme.com");
  expect(await tokenEmail(namespace, "Bearer another")).toBeNull();
  expect(await tokenEmail(namespace, null)).toBeNull();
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
