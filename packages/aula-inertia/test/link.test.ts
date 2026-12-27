// The URLs that `href` writes.
import { expect, test } from "vitest";

import { app } from "./app.ts";

test("href writes the parameters and the query of a link", () => {
  expect(
    app.href({
      to: "/projects/{project}/jobs/{commit}/{kind}/{n}",
      params: { project: "demo", commit: "abc", kind: "build", n: 3 },
    }),
  ).toBe("/projects/demo/jobs/abc/build/3");
  expect(
    app.href({
      to: "/projects/{project}/commits/{...branch}",
      params: { project: "maths", branch: "main" },
      search: { offset: 30 },
    }),
  ).toBe("/projects/maths/commits/main?offset=30");
  expect(app.href({ to: "/projects/{project}/drafts/{...branch}", params: { project: "r", branch: "@a/b" } })).toBe(
    "/projects/r/drafts/@a/b",
  );
  expect(app.href({ to: "/" })).toBe("/");
});

test("a path that ends with /, and a segment with text around its parameter", () => {
  const params = { project: "demo", commit: "abc", video: "one two" };
  expect(app.href({ to: "/r/{project}/@{commit}/{video}/", params })).toBe("/r/demo/@abc/one%20two/");
  expect(app.href({ to: "/git/{project}.git", params: { project: "demo" } })).toBe("/git/demo.git");
});
