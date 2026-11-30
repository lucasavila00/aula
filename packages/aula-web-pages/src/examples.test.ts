import { describe, expect, test } from "vitest";

import { EXAMPLES, exampleFiles } from "./examples.ts";

const [first] = EXAMPLES;
if (first === undefined) throw new Error("no example");

/** Files of this repository, by path. */
const sources = (paths: string[]): Record<string, () => Promise<string>> =>
  Object.fromEntries(paths.map((path) => [path, () => Promise.resolve(`text of ${path}`)]));

describe("the examples' workspace", () => {
  const files = exampleFiles(
    sources([
      `projects/${first}/index.ts`,
      `projects/${first}/notes.md`,
      `projects/${first}/index.test.ts`,
      "projects/kit/package.json",
      "projects/kit/kit.ts",
      "projects/not-an-example/index.ts",
      "projects/index.ts",
      "packages/aula-method/package.json",
      "packages/aula-method/src/index.ts",
      "packages/aula-method/SKILL.md",
      "packages/aula/src/index.ts",
    ]),
  );

  test("has the examples, the kit and the framework package, and an entry that lists the examples", async () => {
    expect(await files.read(`projects/${first}/index.ts`)).toBe(`text of projects/${first}/index.ts`);
    expect(await files.read("node_modules/@beff/aula-method/src/index.ts")).toBe(
      "text of packages/aula-method/src/index.ts",
    );
    for (const path of [
      `projects/${first}/notes.md`,
      `projects/${first}/index.test.ts`,
      "projects/not-an-example/index.ts",
      "projects/index.ts",
      "node_modules/@beff/aula-method/SKILL.md",
      "packages/aula/src/index.ts",
    ]) {
      expect(await files.read(path)).toBeNull();
    }
    const config: unknown = JSON.parse((await files.read("package.json")) ?? "null");
    expect(config).toEqual({ aula: { entry: "projects/examples.ts", theme: "example-kit" } });
    const entry = (await files.read("projects/examples.ts")) ?? "";
    for (const slug of EXAMPLES) expect(entry).toContain(`"./${slug}/index.ts"`);
  });

  test("lists the subfolders of a folder", async () => {
    expect(await files.list("")).toEqual(["node_modules", "projects"]);
    expect(await files.list("projects")).toEqual([first, "kit"].toSorted());
    expect(await files.list("node_modules/@beff")).toEqual(["aula-method"]);
    expect(await files.list("missing")).toEqual([]);
  });
});
