// The headers that the guard of /git/<repository>.git forwards to Artifacts: the Authorization
// header carries the token of remote (`Bearer <token>` from http.extraHeader) or the token of a
// git URL (`Basic`). When Artifacts refuses the token (401), the guard answers with a git ERR
// pkt-line that says how to refresh it.

import { expect, test } from "vitest";

import { artifactHeaders, gitResponse } from "../src/guard.ts";

test("the guard forwards the Authorization header of git, Bearer or Basic", () => {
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

  const basic = artifactHeaders(
    new Request("https://videos.example.com/git/finance.git/info/refs?service=git-upload-pack", {
      headers: { Authorization: `Basic ${btoa("x:art_v2_x_secret")}` },
    }),
  );
  expect(basic.get("authorization")).toBe(`Basic ${btoa("x:art_v2_x_secret")}`);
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
