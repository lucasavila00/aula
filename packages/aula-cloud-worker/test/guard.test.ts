// The headers that the guard of /git/<repository>.git forwards to Artifacts: the Authorization
// header carries the token of remote (`Bearer <token>` from http.extraHeader). When Artifacts
// refuses the token (401), the guard answers with a git ERR pkt-line that says how to refresh it.
// A request with two Authorization headers gets a git ERR pkt-line that says how to keep one. The
// report of an accepted push gives the refs that Artifacts accepted. A push of two refs is refused
// before Artifacts sees it.

import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import type { FetchCapability } from "../src/capabilities.ts";
import type { Env } from "../src/env.ts";
import { acceptedRefs, artifactHeaders, gitResponse, guard } from "../src/guard.ts";
import { concat, FLUSH, pkt } from "../src/pkt.ts";
import { clockAt, NO_NETWORK, NOW } from "./capabilities.ts";
import { memoryD1 } from "./d1.ts";

const ZERO = "0".repeat(40);
const NEXT = "1".repeat(40);
const ONE_DRAFT = "push one draft at a time: git push origin <draft>";

/** The body of a receive-pack push of these two refs, with no pack: the guard refuses two refs
 * before it reads the pack. */
function twoRefs(one: string, two: string): Uint8Array {
  return concat([pkt(`${ZERO} ${NEXT} ${one}\0report-status`), pkt(`${ZERO} ${NEXT} ${two}`), FLUSH]);
}

/** The payload of each pkt-line of `bytes`. */
function payloads(bytes: Uint8Array): string[] {
  const decoder = new TextDecoder();
  const lines: string[] = [];
  let at = 0;
  while (at + 4 <= bytes.length) {
    const length = parseInt(decoder.decode(bytes.subarray(at, at + 4)), 16);
    if (length === 0) {
      at += 4;
      continue;
    }
    lines.push(decoder.decode(bytes.subarray(at + 4, at + length)).replace(/\n$/, ""));
    at += length;
  }
  return lines;
}

test("the guard forwards the Authorization header of git", () => {
  const bearer = artifactHeaders(
    new Request("https://videos.example.com/git/finance.git/info/refs?service=git-upload-pack", {
      headers: {
        Authorization: "Bearer art_v2_x_secret?expires=4000000000",
        "Git-Protocol": "version=2",
        Cookie: "aula-session=not-for-artifacts",
      },
    }),
  );
  expect(bearer.get("authorization")).toBe("Bearer art_v2_x_secret?expires=4000000000");
  expect(bearer.get("git-protocol")).toBe("version=2");
  expect(bearer.get("cookie")).toBeNull();
});

const EXPIRED =
  'the aula-cloud token of this clone expired. Call the tool remote of aula-cloud with the repository "finance", then run: git config http.https://videos.example.com/git/.extraHeader "Authorization: Bearer <the new token>"';

test("a 401 from Artifacts is a git ERR pkt-line for clone, fetch and push", async () => {
  const cases: [string, string, string][] = [
    ["/info/refs", "?service=git-upload-pack", "application/x-git-upload-pack-advertisement"],
    ["/info/refs", "?service=git-receive-pack", "application/x-git-receive-pack-advertisement"],
    ["/git-upload-pack", "", "application/x-git-upload-pack-result"],
    ["/git-receive-pack", "", "application/x-git-receive-pack-result"],
  ];
  for (const [path, search, type] of cases) {
    const request = new Request(`https://videos.example.com/git/finance.git${path}${search}`);
    const answer = await gitResponse(new Response("Unauthorized", { status: 401 }), request, path, "finance");
    expect(answer.status).toBe(200);
    expect(answer.headers.get("content-type")).toBe(type);
    const body = new Uint8Array(await answer.arrayBuffer());
    const text = new TextDecoder().decode(body);
    expect(parseInt(text.slice(0, 4), 16)).toBe(body.length);
    expect(text.slice(4)).toBe(`ERR ${EXPIRED}\n`);
  }
});

test("the guard keeps another status and answer of Artifacts", async () => {
  const request = new Request("https://videos.example.com/git/finance.git/info/refs?service=git-upload-pack");
  const answer = await gitResponse(
    new Response("forbidden", { status: 403, headers: { "Cache-Control": "private" } }),
    request,
    "/info/refs",
    "finance",
  );
  expect(answer.status).toBe(403);
  expect(answer.headers.get("cache-control")).toBe("private");
  expect(await answer.text()).toBe("forbidden");
});

const TWO_TOKENS =
  'this request has two Authorization headers. A clone keeps one token: call the tool remote of aula-cloud with the repository "finance", then run: git config http.https://videos.example.com/git/.extraHeader "Authorization: Bearer <the new token>" (it replaces the old one), and do not also pass -c';

test("a request with two Authorization headers is a git ERR pkt-line, before any other check", async () => {
  // The guard answers before it reads the bindings: the test gives none.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the guard reads no binding for this request
  const env = {} as Env;
  const capabilities = { ...NO_NETWORK, ...clockAt(() => NOW) };
  const cases: [string, string, string, string][] = [
    ["GET", "/info/refs", "?service=git-upload-pack", "application/x-git-upload-pack-advertisement"],
    ["GET", "/info/refs", "?service=git-receive-pack", "application/x-git-receive-pack-advertisement"],
    ["POST", "/git-upload-pack", "", "application/x-git-upload-pack-result"],
    ["POST", "/git-receive-pack", "", "application/x-git-receive-pack-result"],
  ];
  for (const [method, path, search, type] of cases) {
    const request = new Request(`https://videos.example.com/git/finance.git${path}${search}`, {
      method,
      headers: [
        ["Authorization", "Bearer art_v2_old_secret?expires=4000000000"],
        ["Authorization", "Bearer art_v2_new_secret?expires=4000003600"],
      ],
      body: method === "POST" ? FLUSH : null,
    });
    const answer = await guard(capabilities, request, env, "finance", path);
    expect(answer.status).toBe(200);
    expect(answer.headers.get("content-type")).toBe(type);
    expect(new TextDecoder().decode(await answer.arrayBuffer()).slice(4)).toBe(`ERR ${TWO_TOKENS}\n`);
  }
});

test("the report of a push gives the refs that Artifacts accepted, with or without a side band", () => {
  const report = concat([
    pkt("unpack ok\n"),
    pkt("ok refs/heads/maria/two-columns\n"),
    pkt("ng refs/heads/bob/columns non-fast-forward\n"),
    pkt("ok refs/heads/carol/columns\n"),
    FLUSH,
  ]);
  const accepted = ["refs/heads/maria/two-columns", "refs/heads/carol/columns"];
  expect(acceptedRefs(report, ["report-status"])).toEqual(accepted);
  // In the side band, the report is in band 1, cut anywhere; band 2 is progress.
  const banded = concat([
    pkt(concat([Uint8Array.of(2), new TextEncoder().encode("Resolving deltas: 100%\n")])),
    pkt(concat([Uint8Array.of(1), report.subarray(0, 20)])),
    pkt(concat([Uint8Array.of(1), report.subarray(20)])),
    FLUSH,
  ]);
  expect(acceptedRefs(banded, ["report-status", "side-band-64k"])).toEqual(accepted);
  expect(acceptedRefs(concat([pkt("unpack ok\n"), FLUSH]), ["report-status"])).toEqual([]);
});

test("a push of two refs is refused, and Artifacts gets nothing", async () => {
  let sent = 0;
  const capabilities = {
    ...Capabilities.create<FetchCapability>({
      http: async () => {
        sent += 1;
        throw new Error("Artifacts must get nothing");
      },
    }),
    ...clockAt(() => NOW),
  };
  const repo = {
    [Symbol.dispose]() {},
    info: async () => ({ remote: "https://artifacts.example/finance.git" }),
  };
  const artifacts = { get: async () => repo };
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a fake Artifacts binding with the methods the guard uses
  const binding = artifacts as unknown as Artifacts;
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the guard reads only DB and ARTIFACTS for this push
  const env = { DB: memoryD1(async () => {}), ARTIFACTS: binding } as Env;
  const request = new Request("https://videos.example.com/git/finance.git/git-receive-pack", {
    method: "POST",
    headers: { Authorization: "Bearer art_v2_x_secret?expires=4000000000" },
    body: twoRefs("refs/heads/ana/one", "refs/heads/ana/two"),
  });
  const answer = await guard(capabilities, request, env, "finance", "/git-receive-pack");
  expect(answer.status).toBe(200);
  expect(answer.headers.get("content-type")).toBe("application/x-git-receive-pack-result");
  expect(payloads(new Uint8Array(await answer.arrayBuffer()))).toEqual([
    "unpack ok",
    `ng refs/heads/ana/one ${ONE_DRAFT}`,
    `ng refs/heads/ana/two ${ONE_DRAFT}`,
  ]);
  expect(sent).toBe(0);
});
