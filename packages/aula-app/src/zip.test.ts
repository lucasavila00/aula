import { strToU8, zipSync } from "fflate";
import { expect, test } from "vitest";

import { zipFiles } from "./zip.ts";

test("a zip's files: their text, the subfolders of a folder, and null for a missing file", async () => {
  const files = zipFiles(
    zipSync({
      "package.json": strToU8(`{"aula":{"entry":"projects/a/index.ts","theme":"kit"}}`),
      "projects/a/index.ts": strToU8("export default 1;"),
      "node_modules/kit/package.json": strToU8("{}"),
      "node_modules/@scope/b/index.js": strToU8(""),
    }),
  );
  expect({
    entry: await files.read("projects/a/index.ts"),
    missing: await files.read("projects/a/other.ts"),
    root: await files.list(""),
    modules: await files.list("node_modules"),
    none: await files.list("projects/a"),
  }).toMatchInlineSnapshot(`
    {
      "entry": "export default 1;",
      "missing": null,
      "modules": [
        "@scope",
        "kit",
      ],
      "none": [],
      "root": [
        "node_modules",
        "projects",
      ],
    }
  `);
});

test("a path that leaves the root throws", () => {
  expect(() => zipFiles(zipSync({ "../evil.ts": strToU8("") }))).toThrowErrorMatchingInlineSnapshot(
    `[Error: the zip has the path ../evil.ts, which is outside its root]`,
  );
});
