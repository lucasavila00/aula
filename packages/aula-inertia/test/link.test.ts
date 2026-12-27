// The URLs that `href` writes.
import { expect, test } from "vitest";

import { app } from "./app.ts";

test("href writes the parameters and the query of a link", () => {
  expect(
    app.href({
      to: "/projects/{project}/jobs/{commit}/{kind}/{n}",
      params: { project: "one two", commit: "@abc", kind: "a/b", n: 3 },
    }),
  ).toBe("/projects/one%20two/jobs/@abc/a%2Fb/3");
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
