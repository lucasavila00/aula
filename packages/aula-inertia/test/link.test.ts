// The links that `href` writes and `linkAt` reads.
import { expect, test } from "vitest";

import { app } from "./app.ts";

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
