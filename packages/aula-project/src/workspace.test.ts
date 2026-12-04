import { describe, expect, test } from "vitest";

import { loadProjects, workspaceHost, type WorkspaceFiles } from "./workspace.ts";

/** A workspace in memory: an `index.ts` in each folder of `projects`. */
const workspace = (projects: string[]): WorkspaceFiles => {
  const files = new Set(projects.map((folder) => `${folder}/index.ts`));
  return {
    name: () => Promise.resolve("course"),
    read: (path) => Promise.resolve(files.has(path) ? "" : null),
    list: (folder) => {
      const prefix = folder === "" ? "" : `${folder}/`;
      const names = projects.filter((p) => p.startsWith(prefix)).map((p) => p.slice(prefix.length).split("/")[0] ?? "");
      return Promise.resolve([...new Set(names)]);
    },
  };
};

/** A step that the test must not reach. */
const unreached = (): never => {
  throw new Error("the load went past the list of the projects");
};

/** A bundler's build that never answers. */
const unanswered = (): Promise<never> => new Promise(() => undefined);

describe("loadProjects", () => {
  test("two projects with one name, after the order prefix, are a diagnostic that names both folders", async () => {
    const files = workspace(["01-rows", "02-basics/03-rows"]);
    const loaded = await loadProjects(
      files,
      workspaceHost(() => []),
      { load: unreached },
      { build: unreached },
      {},
    );
    expect(loaded).toMatchObject({
      _tag: "Left",
      left: [{ severity: "error", message: "two projects have the name rows: 01-rows and 02-basics/03-rows" }],
    });
  });

  test("it tells when the engine is loaded, while the bundle is still in progress", async () => {
    const loaded = Promise.withResolvers<void>();
    // A bundler that never answers: the load stays at the bundle, after the engine's load.
    void loadProjects(
      workspace(["01-rows"]),
      workspaceHost(() => []),
      { load: unreached },
      { build: unanswered },
      {},
      () => {
        loaded.resolve();
      },
    );
    await expect(loaded.promise).resolves.toBeUndefined();
  });
});
