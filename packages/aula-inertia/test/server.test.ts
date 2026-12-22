// The server of the library: the requests of crates/aula-inertia/tests/requests.json, which the test of
// the Rust server sends too. Then the links that `href` writes and `linkAt` reads.
/// <reference types="node" />
import { readFileSync } from "node:fs";

import type { Capabilities, Capability } from "@beff/diy";
import { expect, test } from "vitest";

import { away, createServer, failure, pageAt, redirect } from "../src/server.ts";

import { app } from "./app.ts";

const capabilities: Capabilities<Capability<"clock", { wall(): number }>> = { clock: { wall: () => 0 } };

const ORIGIN = "https://app.example";

/** The server of crates/aula-inertia/tests/protocol.rs, in TypeScript. */
const server = createServer<Capability<"clock", { wall(): number }>>()(app, {
  version: "1",
  // The Rust server escapes the JSON itself. Here the document does it, as in aula-cloud-worker.
  document: (pageJson) => `<html>${pageJson.replace(/</g, "\\u003c")}</html>`,
  origin: () => ORIGIN,
  guard: (_capabilities, request) => (request.headers.has("X-Signed-Out") ? away("/login?next=%2F") : null),
  error: (_capabilities, _request, status, message) => ({ component: "Error", props: { status, message } }),
  pages: {
    "/": () => ({ title: "Home" }),
    "/projects/{repository}/drafts/{...branch}": (_capabilities, _request, { params }) => params,
    "/projects/{repository}/commits/{...branch}": (_capabilities, _request, { params, search }) => ({
      ...params,
      offset: search.offset ?? 0,
      view: search.view,
    }),
    "/repositories/{project}/jobs/{commit}/{kind}/{n}": (_capabilities, _request, { params }) => params,
  },
  actions: {
    "/actions/draft/publish": (_capabilities, request, { repository, branch }) => {
      const kind = new URL(request.url).searchParams.get("reply");
      if (kind === "away") return away("https://login.example/out", { "Set-Cookie": "session=; Max-Age=0" });
      if (kind === "failure") return failure(422, "no");
      if (kind === "page") {
        return pageAt(
          app,
          { to: "/projects/{repository}/drafts/{...branch}", params: { repository, branch } },
          { repository, branch },
        );
      }
      if (kind === "errors") return pageAt(app, { to: "/" }, { title: "Home", errors: { id: "taken" } });
      return redirect(
        app.href({
          to: "/projects/{repository}/commits/{...branch}",
          params: { repository, branch },
          search: { offset: 30, view: null },
        }),
      );
    },
    "/actions/job/retry": (_capabilities, _request, body) =>
      redirect(
        app.href({
          to: "/repositories/{project}/jobs/{commit}/{kind}/{n}",
          params: { project: "@a:b", commit: "x/y z", kind: body.codeMode ? body.redirect : "commit", n: body.n },
        }),
      ),
    "/actions/leave": () => redirect("/"),
  },
});

const HEADERS = ["content-type", "location", "set-cookie", "vary", "x-inertia", "x-inertia-location"];

const requests: {
  name: string;
  method: string;
  path: string;
  headers?: Record<string, string> | null | undefined;
  body?: object | string | null | undefined;
  answer: { status: number; headers: Record<string, string>; body?: object | string | null | undefined };
}[] = JSON.parse(readFileSync(new URL("../../../crates/aula-inertia/tests/requests.json", import.meta.url), "utf8"));

test.each(requests)("$name", async ({ method, path, headers, body, answer }) => {
  const response =
    (await server.fetch(
      capabilities,
      new Request(`${ORIGIN}${path}`, {
        method,
        headers: Object.entries(headers ?? {}),
        ...(body == null ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) }),
      }),
    )) ?? new Response("no page", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  // The HTTP server of an entry sends no body for HEAD.
  const text = method === "HEAD" ? "" : await response.text();
  expect({
    status: response.status,
    headers: Object.fromEntries([...response.headers].filter(([name]) => HEADERS.includes(name))),
    ...("body" in answer ? { body: typeof answer.body === "string" ? text : JSON.parse(text) } : {}),
  }).toEqual(answer);
});

test("linkAt reads back the link of a URL that href wrote", () => {
  expect(app.linkAt("/repositories/demo/jobs/abc/build/3")).toEqual({
    to: "/repositories/{project}/jobs/{commit}/{kind}/{n}",
    params: { project: "demo", commit: "abc", kind: "build", n: 3 },
  });
  expect(app.linkAt("https://app.example/projects/repo/commits/main?offset=30")).toEqual({
    to: "/projects/{repository}/commits/{...branch}",
    params: { repository: "repo", branch: "main" },
    search: { offset: 30 },
  });
  expect(
    app.href({ to: "/projects/{repository}/drafts/{...branch}", params: { repository: "r", branch: "@a/b" } }),
  ).toBe("/projects/r/drafts/@a/b");
  expect(app.linkAt("/repositories/demo/jobs/abc/build/three")).toBeNull();
  expect(app.linkAt("/missing")).toBeNull();
  expect(app.linkAt("/repositories/demo/jobs/abc/build/3/more")).toBeNull();
});
