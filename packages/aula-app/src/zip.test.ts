import { strToU8, zipSync } from "fflate";
import { expect, test } from "vitest";

import { zipFiles } from "./zip.ts";

test("a zip's files: their text, the subfolders of a folder, and null for a missing file", async () => {
  const files = zipFiles(
    zipSync({
      "index.ts": strToU8("export default 1;"),
      "pictures/a/vault.svg": strToU8("<svg/>"),
      "node_modules/kit/package.json": strToU8("{}"),
      "node_modules/@scope/b/index.js": strToU8(""),
    }),
    "demo",
  );
  expect(await files.bundle()).toBeNull();
  expect({
    entry: await files.source?.read("index.ts"),
    missing: await files.source?.read("other.ts"),
    root: await files.source?.list(""),
    modules: await files.source?.list("node_modules"),
    none: await files.source?.list("pictures/a"),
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
        "pictures",
      ],
    }
  `);
});

test("a zip's file bytes are the bytes of the file, and null for a missing file", async () => {
  const clip = Uint8Array.of(0, 255, 7, 128);
  const files = zipFiles(zipSync({ "clips/a.mp4": clip }), "demo");
  expect(await files.bytes("clips/a.mp4")).toEqual(clip);
  expect(await files.bytes("clips/b.mp4")).toBeNull();
});

test("a path that leaves the root throws", () => {
  expect(() => zipFiles(zipSync({ "../evil.ts": strToU8("") }), "evil")).toThrowErrorMatchingInlineSnapshot(
    `[Error: the zip has the path ../evil.ts, which is outside its root]`,
  );
});
