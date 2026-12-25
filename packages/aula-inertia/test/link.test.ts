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

test("a path that ends with /, and a segment with text around its parameter", () => {
  const video = {
    to: "/r/{repository}/@{commit}/{video}/",
    params: { repository: "demo", commit: "abc", video: "one two" },
  } as const;
  expect(app.href(video)).toBe("/r/demo/@abc/one%20two/");
  expect(app.linkAt("/r/demo/@abc/one%20two/")).toEqual(video);
  expect(app.linkAt("/r/demo/%40abc/one%20two/")).toEqual(video);
  expect(app.linkAt("/r/demo/one/")?.to).toBe("/r/{repository}/{video}/");
  const remote = { to: "/git/{repository}.git", params: { repository: "demo" } } as const;
  expect(app.href(remote)).toBe("/git/demo.git");
  expect(app.linkAt("/git/demo.git")).toEqual(remote);
  const others = ["/r/demo/@abc/one", "/r/demo/abc/one/", "/r/demo/@/one/", "/r/demo/one", "/git/demo", "/git/.git"];
  expect(others.filter((path) => app.linkAt(path) != null)).toEqual([]);
  expect(app.linkAt("/repositories/demo/jobs/abc/build/3/")).toBeNull();
  expect(app.linkAt("/")).toEqual({ to: "/", params: {} });
});
