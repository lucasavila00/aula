// The web app and the Worker agree on the name of the route of the commits.

import { expect, test } from "vitest";

import { appArtifactsUrl, libraryArtifactsPath } from "../src/artifacts.ts";

const REPOS = "/api/artifacts/namespaces/default/repos";

test("the log of a repository has another name in the web app, and the Worker gives the library its own", () => {
  for (const name of ["finance", "log", "commits"]) {
    expect(appArtifactsUrl(`${REPOS}/${name}/log?ref=main&limit=1`)).toBe(`${REPOS}/${name}/commits?ref=main&limit=1`);
    expect(libraryArtifactsPath(`${REPOS}/${name}/commits`)).toBe(`${REPOS}/${name}/log`);
    expect(libraryArtifactsPath(`${REPOS}/${name}/log`)).toBeNull();
  }
});

test("each other route stays, also when a repository, a ref or a file is named log or commits", () => {
  for (const path of [
    `${REPOS}/log`,
    `${REPOS}/commits`,
    `${REPOS}/log/_sdk/refs`,
    `${REPOS}/finance/raw/main/log`,
    `${REPOS}/finance/raw/main/repos/x/commits`,
    `${REPOS}/finance/commit/0123abc`,
  ]) {
    expect(appArtifactsUrl(path)).toBe(path);
    expect(libraryArtifactsPath(path)).toBe(path);
  }
  const file = `${REPOS}/finance/file?ref=main&path=/namespaces/a/repos/b/log`;
  expect(appArtifactsUrl(file)).toBe(file);
});
