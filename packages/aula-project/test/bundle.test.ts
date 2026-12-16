// The bundle of a root is split at each `import()` (ADR 16): the entry file has the entry module
// and what it imports with an `import` statement, and each lazy part is an entry file of its own.
import { expect, test } from "vitest";

import { loadedInputs } from "../src/bundle.ts";
import { bundled, chapter, thumbnail, video } from "./root-tree.ts";

test(
  "the entry file loads no chapter: each chapter and the thumbnail are entry files of their own",
  { timeout: 60_000 },
  async () => {
    const bundle = await bundled({
      "index.ts": video('[() => import("./one.ts")]', ""),
      "one.ts": chapter('import { LARGE } from "./large.ts";\nexport const size = LARGE.length;'),
      "large.ts": `export const LARGE = ${JSON.stringify("large-module-marker ".repeat(2000))};\n`,
      "thumbnail.ts": thumbnail(""),
    });
    const entry = loadedInputs(bundle.outputs, bundle.entry);
    expect(entry).toContain("index.ts");
    expect([...entry]).not.toContain("one.ts");
    expect([...entry]).not.toContain("large.ts");
    expect(bundle.files.find((file) => file.path === bundle.entry)?.code).not.toContain("large-module-marker");
    const parts = Object.values(bundle.outputs).flatMap((output) => (output.entry == null ? [] : [output.entry]));
    expect(parts.toSorted()).toEqual(["one.ts", "thumbnail.ts"]);
  },
);

test("statics has the modules of the tree that each module imports with an import statement", async () => {
  const bundle = await bundled({
    "index.ts": video('[() => import("./one.ts")]', ""),
    "one.ts": chapter('import { RADIUS } from "./shared.ts";\nexport const size = RADIUS;'),
    "shared.ts": "export const RADIUS = 2;\n",
    "thumbnail.ts": thumbnail('import { RADIUS } from "./shared.ts";\nexport const size = RADIUS;'),
  });
  expect(bundle.statics["one.ts"]).toEqual(["shared.ts"]);
  expect(bundle.statics["thumbnail.ts"]).toEqual(["shared.ts"]);
  // An `import()` is not an import statement.
  expect(bundle.statics["index.ts"]).toEqual([]);
});
