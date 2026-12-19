// The git URL and write token of the tool remote, and the clone command that puts the token in an
// Authorization header for the app's /git/ paths only.

import { expect, test } from "vitest";

import { cloneCommand, headerKey, remote } from "../src/repos.ts";

const TOKEN = "art_v2_x_secret?expires=4000000000";

test("remote gives a plain git URL and a write token of one hour", async () => {
  const created: [string | null | undefined, number | null | undefined][] = [];
  const repo = {
    [Symbol.dispose]() {},
    createToken: async (scope?: "write" | "read" | null | undefined, ttl?: number | null | undefined) => {
      created.push([scope, ttl]);
      return { id: "id", plaintext: TOKEN, scope: "write", expiresAt: "2026-12-19T12:00:00Z" };
    },
    revokeToken: async () => true,
  };
  const fake = { get: async () => repo };
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a fake Artifacts binding with the methods remote uses
  const artifacts = fake as unknown as Artifacts;
  const app = new URL("https://videos.example.com");
  expect(await remote(artifacts, app, "finance")).toEqual({
    url: "https://videos.example.com/git/finance.git",
    token: TOKEN,
  });
  expect(created).toEqual([["write", 3600]]);
});

test("cloneCommand puts the token in an Authorization header for the app's /git/ paths only", () => {
  const app = new URL("https://videos.example.com");
  const url = "https://videos.example.com/git/finance.git";
  expect(headerKey(app)).toBe("http.https://videos.example.com/git/.extraHeader");
  expect(cloneCommand(app, { url, token: TOKEN })).toBe(
    `git clone -c http.https://videos.example.com/git/.extraHeader="Authorization: Bearer ${TOKEN}" ${url}`,
  );
  expect(cloneCommand(app, { url, token: 'a"b$c`d\\e' })).toContain('"Authorization: Bearer a\\"b\\$c\\`d\\\\e"');
});
