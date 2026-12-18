// The bundle of a root is split at each `import()` (ADR 16): the entry file has the entry module
// and what it imports with an `import` statement, and each lazy part is an entry file of its own.
import { expect, test } from "vitest";

import { bundleGraph, lazyOutputs, loadedInputs } from "../src/bundle.ts";
import { bundled, bundledRoot, chapter, thumbnail, video } from "./root-tree.ts";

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
    const entry = loadedInputs(bundle.metafile, bundle.entry);
    expect(entry).toContain("index.ts");
    expect([...entry]).not.toContain("one.ts");
    expect([...entry]).not.toContain("large.ts");
    expect(bundle.files.find((file) => file.path === bundle.entry)?.code).not.toContain("large-module-marker");
    expect([...lazyOutputs(bundle.metafile, bundle.entry).keys()].toSorted()).toEqual(["one.ts", "thumbnail.ts"]);
  },
);

test("bundleGraph gives each part with what loads with it, and the import statements of each module", async () => {
  const bundle = await bundled({
    "index.ts": video('[() => import("./one.ts")]', ""),
    "one.ts": chapter('import { RADIUS } from "./shared.ts";\nexport const size = RADIUS;'),
    "shared.ts": "export const RADIUS = 2;\n",
    "thumbnail.ts": thumbnail('import { RADIUS } from "./shared.ts";\nexport const size = RADIUS;'),
  });
  const graph = bundleGraph(bundle.metafile, bundle.entry);
  expect(graph.parts[0]?.module).toBeUndefined();
  expect(graph.parts[0]?.loads).toContain("index.ts");
  expect(graph.parts.find((part) => part.module === "one.ts")?.loads.toSorted()).toEqual(["one.ts", "shared.ts"]);
  const importers = graph.imports.filter((m) => m.imports.includes("shared.ts")).map((m) => m.module);
  expect(importers.toSorted()).toEqual(["one.ts", "thumbnail.ts"]);
  // An `import()` is not an import statement.
  expect(graph.imports.filter((m) => m.imports.includes("one.ts"))).toEqual([]);
});

test("a lazy part that does not parse is a part that throws its error: a module of the entry stops the bundle", async () => {
  const bundle = await bundled({
    "index.ts": video('[() => import("./one.ts"), () => import("./two.ts")]', ""),
    "one.ts": chapter(""),
    "two.ts": "const x = ;\n",
    "thumbnail.ts": thumbnail(""),
  });
  const two = lazyOutputs(bundle.metafile, bundle.entry).get("two.ts");
  expect(bundle.files.find((file) => file.path === two)?.code).toContain('"code": "bundle-error"');
  expect(
    await bundledRoot({
      "index.ts": video('[() => import("./one.ts")]', 'import "./shared.ts";'),
      "one.ts": chapter(""),
      "shared.ts": "const x = ;\n",
      "thumbnail.ts": thumbnail(""),
    }),
  ).toMatchObject({
    _tag: "Left",
    left: [{ code: "bundle-error", message: 'Unexpected ";"', location: { file: "shared.ts", line: 1, col: 11 } }],
  });
});
