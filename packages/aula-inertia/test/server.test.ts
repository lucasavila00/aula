// The server of the library: HTML and JSON pages, the protocol errors, each reply, and a path
// with a rest parameter and a number parameter that `href` writes back.
import type { Capabilities, Capability } from "@beff/diy";
import { expect, test } from "vitest";

import { away, createServer, failure, pageAt, redirect } from "../src/server.ts";

import { app } from "./app.ts";

const capabilities: Capabilities<Capability<"clock", { wall(): number }>> = { clock: { wall: () => 0 } };

const ORIGIN = "https://app.example";

const server = createServer<Capability<"clock", { wall(): number }>>()(app, {
  version: "1",
  document: (pageJson) => `<html>${pageJson}</html>`,
  origin: () => ORIGIN,
  guard: () => null,
  error: (_capabilities, _request, status, message) => ({ component: "Error", props: { status, message } }),
  pages: {
    "/": () => ({ title: "Home" }),
    "/projects/{repository}/drafts/{...branch}": (_capabilities, _request, { params }) => ({
      repository: params.repository,
      branch: params.branch,
    }),
    "/projects/{repository}/commits/{...branch}": (_capabilities, _request, { params, search }) => ({
      repository: params.repository,
      branch: params.branch,
      offset: search.offset == null ? 0 : search.offset,
    }),
    "/repositories/{project}/jobs/{commit}/{kind}/{n}": (_capabilities, _request, { params }) => params,
  },
  actions: {
    "/actions/draft/publish": (_capabilities, request, body) => {
      const kind = new URL(request.url).searchParams.get("reply");
      if (kind === "away") return away("https://login.example/out");
      if (kind === "failure") return failure(422, "no");
      if (kind === "page") {
        return pageAt(
          app,
          {
            to: "/projects/{repository}/drafts/{...branch}",
            params: { repository: body.repository, branch: body.branch },
          },
          { repository: body.repository, branch: body.branch },
        );
      }
      return redirect(app.href({ to: "/" }));
    },
  },
});

function get(path: string, headers?: Record<string, string> | null | undefined): Promise<Response | null | undefined> {
  return server.fetch(
    capabilities,
    headers == null ? new Request(`${ORIGIN}${path}`) : new Request(`${ORIGIN}${path}`, { headers }),
  );
}

function post(reply: string, visit: boolean): Promise<Response | null | undefined> {
  return server.fetch(
    capabilities,
    new Request(`${ORIGIN}/actions/draft/publish?reply=${reply}`, {
      method: "POST",
      headers: {
        Origin: ORIGIN,
        "Content-Type": "application/json",
        ...(visit ? { "X-Inertia": "true", "X-Inertia-Version": "1" } : {}),
      },
      body: JSON.stringify({ repository: "r", branch: "feat/x", commit: "c" }),
    }),
  );
}

test("a first load is HTML of the document, and a visit is the page as JSON", async () => {
  const html = await get("/");
  expect(html?.status).toBe(200);
  expect(html?.headers.get("Content-Type")).toBe("text/html; charset=utf-8");
  expect(await html?.text()).toContain('"component":"Home"');
  expect(await (await get("/"))?.text()).toContain('"title":"Home"');

  const visit = await get("/", { "X-Inertia": "true", "X-Inertia-Version": "1" });
  expect(visit?.status).toBe(200);
  expect(visit?.headers.get("X-Inertia")).toBe("true");
  expect(await visit?.json()).toMatchObject({
    component: "Home",
    props: { title: "Home", errors: {} },
    url: "/",
    version: "1",
  });

  const partial = await get("/", {
    "X-Inertia": "true",
    "X-Inertia-Version": "1",
    "X-Inertia-Partial-Component": "Home",
    "X-Inertia-Partial-Data": "errors",
  });
  expect((await partial?.json())?.props).toEqual({ errors: {} });
});

test("a page with a wrong method is 405, a stale visit is 409, a bad query is 400", async () => {
  const posted = await server.fetch(capabilities, new Request(`${ORIGIN}/`, { method: "POST" }));
  expect(posted?.status).toBe(405);

  const stale = await get("/", { "X-Inertia": "true", "X-Inertia-Version": "0" });
  expect(stale?.status).toBe(409);
  expect(stale?.headers.get("X-Inertia-Location")).toBe(`${ORIGIN}/`);

  const bad = await get("/projects/repo/commits/main?offset=no");
  expect(bad?.status).toBe(400);
  expect(await bad?.text()).not.toBe("");
});

test("an action with a wrong method is 405, a wrong origin is 403, a bad body is 400", async () => {
  const getAction = await server.fetch(capabilities, new Request(`${ORIGIN}/actions/draft/publish`));
  expect(getAction?.status).toBe(405);

  const origin = await server.fetch(
    capabilities,
    new Request(`${ORIGIN}/actions/draft/publish`, {
      method: "POST",
      headers: { Origin: "https://other.example", "Content-Type": "application/json" },
      body: JSON.stringify({ repository: "r", branch: "b", commit: "c" }),
    }),
  );
  expect(origin?.status).toBe(403);

  const bad = await server.fetch(
    capabilities,
    new Request(`${ORIGIN}/actions/draft/publish`, {
      method: "POST",
      headers: { Origin: ORIGIN, "Content-Type": "application/json" },
      body: JSON.stringify({ repository: "r" }),
    }),
  );
  expect(bad?.status).toBe(400);
});

test("each reply answers as the protocol says", async () => {
  const redirected = await post("redirect", true);
  expect(redirected?.status).toBe(303);
  expect(redirected?.headers.get("Location")).toBe("/");

  const awayVisit = await post("away", true);
  expect(awayVisit?.status).toBe(409);
  expect(awayVisit?.headers.get("X-Inertia-Location")).toBe("https://login.example/out");
  const awayLoad = await post("away", false);
  expect(awayLoad?.status).toBe(302);
  expect(awayLoad?.headers.get("Location")).toBe("https://login.example/out");

  const failedVisit = await post("failure", true);
  expect(failedVisit?.status).toBe(422);
  expect(await failedVisit?.json()).toMatchObject({ component: "Error", props: { status: 422, message: "no" } });
  const failedLoad = await post("failure", false);
  expect(failedLoad?.status).toBe(422);
  expect(await failedLoad?.text()).toBe("no");

  const shown = await post("page", true);
  expect(shown?.status).toBe(200);
  expect(await shown?.json()).toMatchObject({
    component: "Branch",
    url: "/projects/r/drafts/feat/x",
    props: { repository: "r", branch: "feat/x" },
  });
});

test("a rest parameter and a number parameter round-trip with href", async () => {
  const branch = await get("/projects/repo/drafts/feat/x");
  expect(await branch?.text()).toContain('"branch":"feat/x"');
  expect(
    app.href({ to: "/projects/{repository}/drafts/{...branch}", params: { repository: "repo", branch: "feat/x" } }),
  ).toBe("/projects/repo/drafts/feat/x");

  const jobPath = "/repositories/demo/jobs/abc/build/3";
  const job = await get(jobPath, { "X-Inertia": "true", "X-Inertia-Version": "1" });
  expect(await job?.json()).toMatchObject({
    component: "Job",
    props: { project: "demo", commit: "abc", kind: "build", n: 3 },
  });
  expect(
    app.href({
      to: "/repositories/{project}/jobs/{commit}/{kind}/{n}",
      params: { project: "demo", commit: "abc", kind: "build", n: 3 },
    }),
  ).toBe(jobPath);

  const commits = await get("/projects/repo/commits/main?offset=30", { "X-Inertia": "true", "X-Inertia-Version": "1" });
  expect(await commits?.json()).toMatchObject({ props: { offset: 30 } });
  expect(
    app.href({
      to: "/projects/{repository}/commits/{...branch}",
      params: { repository: "repo", branch: "main" },
      search: { offset: 30 },
    }),
  ).toBe("/projects/repo/commits/main?offset=30");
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

test("a path that is no page and no action is null", async () => {
  expect(await get("/missing")).toBeNull();
});
