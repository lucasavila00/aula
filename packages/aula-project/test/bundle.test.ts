// The bundle of a repository is split at each `import()` (ADR 16): the entry file has the entry module
// and what it imports with an `import` statement, and each lazy part is an entry file of its own.
import * as esbuild from "esbuild-wasm";
import { describe, expect, test } from "vitest";

import { videoRun } from "@beff/aula";
import { pageEngine } from "aula-engine/test";
import { fileAsset, getEngine, isAsset } from "aula-engine";

import {
  type Bundle,
  bundle,
  bundleGraph,
  bundleWorkspace,
  lazyOutputs,
  loadedInputs,
  PROVIDED_IMPORTS,
  resolvePackage,
  type Tree,
} from "../src/bundle.ts";
import { bundled, chapter, thumbnail, video } from "./repository-tree.ts";

/** The root bag of the tests. */
const tested = await pageEngine();

test(
  "the entry file loads no chapter: each chapter and the thumbnail are entry files of their own",
  { timeout: 60_000 },
  async () => {
    const built = await bundled({
      "index.ts": video('[() => import("./one.ts")]', ""),
      "one.ts": chapter('import { LARGE } from "./large.ts";\nexport const size = LARGE.length;'),
      "large.ts": `export const LARGE = ${JSON.stringify("large-module-marker ".repeat(2000))};\n`,
      "thumbnail.ts": thumbnail(""),
    });
    const entry = loadedInputs(built.metafile, built.entry);
    expect(entry).toContain("index.ts");
    expect([...entry]).not.toContain("one.ts");
    expect([...entry]).not.toContain("large.ts");
    expect(built.files.find((file) => file.path === built.entry)?.code).not.toContain("large-module-marker");
    expect([...lazyOutputs(built.metafile, built.entry).keys()].toSorted()).toEqual(["one.ts", "thumbnail.ts"]);
  },
);

test("bundleGraph gives each part with what loads with it, and the import statements of each module", async () => {
  const built = await bundled({
    "index.ts": video('[() => import("./one.ts")]', ""),
    "one.ts": chapter('import { RADIUS } from "./shared.ts";\nexport const size = RADIUS;'),
    "shared.ts": "export const RADIUS = 2;\n",
    "thumbnail.ts": thumbnail('import { RADIUS } from "./shared.ts";\nexport const size = RADIUS;'),
  });
  const graph = bundleGraph(built.metafile, built.entry, built.imports);
  expect(graph.parts[0]?.module).toBeUndefined();
  expect(graph.parts[0]?.loads).toContain("index.ts");
  expect(graph.parts.find((part) => part.module === "one.ts")?.loads.toSorted()).toEqual(["one.ts", "shared.ts"]);
  const importers = graph.imports
    .filter((m) => m.imports.some((one) => one.module === "shared.ts"))
    .map((m) => m.module);
  expect(importers.toSorted()).toEqual(["one.ts", "thumbnail.ts"]);
  // An `import()` is not an import statement.
  expect(graph.imports.filter((m) => m.imports.some((one) => one.module === "one.ts"))).toEqual([]);
  // A module of a package is marked, and each statement gives its place.
  expect(graph.imports.find((m) => m.module === "index.ts")?.packageModule).toBe(false);
  expect(
    graph.imports.find((m) => m.module === "one.ts")?.imports.find((one) => one.module === "shared.ts")?.place,
  ).toEqual({ file: "one.ts", line: 2, col: 24 });
});

/** A checkout in memory. */
const tree = (files: Record<string, string>, folders: Record<string, string[]>): Tree => ({
  read: (path) => Promise.resolve(files[path]),
  list: (folder) => Promise.resolve(folders[folder] ?? []),
});

const files = {
  "videos/index.ts": [
    `import { AulaVideo, m, say } from "@beff/aula";`,
    `import first from "./first.ts";`,
    `export default AulaVideo({ thumbnail: () => import("./thumbnail.ts"), id: "t", music: false, title: say\`T\`, chapters: [first] });`,
  ].join("\n"),
  "videos/first.ts": [
    `import { kit } from "example-kit";`,
    `import { helper } from "../shared/helper";`,
    `type Unused = { a: number };`,
    `export default function first(x: number): number {`,
    `  return helper(x) + kit.size;`,
    `}`,
  ].join("\n"),
  "videos/thumbnail.ts": `import { AulaThumbnail, m } from "@beff/aula";\nexport default AulaThumbnail(() => m.Circle());\n`,
  "shared/helper.ts": `export const helper = (x: number): number => {\n  throw new Error("boom " + String(x));\n};\n`,
};

/** The bundle of `entry`; a Left fails the test. */
async function bundledTree(t: Tree, entry: string): Promise<Bundle> {
  const out = await bundle(esbuild, t, entry, imports);
  expect(out._tag).toBe("Right");
  return out._tag === "Right"
    ? out.right
    : { entry: "", files: [], metafile: { inputs: {}, outputs: {} }, inputs: [], imports: [] };
}

/** The code of the entry file of `out`. */
const entryCode = (out: { entry: string; files: readonly { path: string; code: string }[] }): string =>
  out.files.find((file) => file.path === out.entry)?.code ?? "";

const imports = { "@beff/aula": "https://pages.test/assets/aula.js", "example-kit": "blob:https://pages.test/kit" };

describe("bundle", () => {
  test("follows relative imports, strips types and keeps the import map external", async () => {
    await using _run = await videoRun(await pageEngine());
    const out = await bundledTree(tree(files, {}), "videos/index.ts");
    const code = entryCode(out);
    expect(code).toContain(`from "https://pages.test/assets/aula.js"`);
    expect(code).toContain(`from "blob:https://pages.test/kit"`);
    expect(code).not.toContain("Unused");
    // Each file names its map, next to it.
    expect(code).toContain(`//# sourceMappingURL=${out.entry.split("/").at(-1) ?? ""}.map`);
    const map = out.files.find((file) => file.path === out.entry)?.map ?? "";
    for (const file of ["shared/helper.ts", "videos/first.ts", "videos/index.ts"]) {
      expect(map).toContain(`"tree:${file}"`);
    }
    expect(out.inputs.toSorted()).toEqual([
      "shared/helper.ts",
      "videos/first.ts",
      "videos/index.ts",
      "videos/thumbnail.ts",
    ]);
  });

  test("a syntax error names the original place", async () => {
    await using _run = await videoRun(await pageEngine());
    const broken = { ...files, "videos/first.ts": "export default (;\n" };
    expect(await bundle(esbuild, tree(broken, {}), "videos/index.ts", imports)).toMatchObject({
      _tag: "Left",
      left: [
        {
          code: "bundle-error",
          location: { file: "videos/first.ts", line: 1, col: 17 },
          message: 'Unexpected ";"',
        },
      ],
    });
  });

  test("a bare import resolves in node_modules, with the package's exports", async () => {
    await using _run = await videoRun(await pageEngine());
    const other = {
      ...files,
      "videos/first.ts": `import { x } from "@scope/lib/runtime";\nexport default x;\n`,
      "node_modules/@scope/lib/package.json": JSON.stringify({
        exports: { ".": "./index.js", "./runtime": { types: "./r.d.ts", import: "./esm/runtime.js" } },
      }),
      "node_modules/@scope/lib/esm/runtime.js": "export const x = 42;\n",
    };
    const out = await bundledTree(tree(other, {}), "videos/index.ts");
    expect(entryCode(out)).toContain("42");
    const missing = { ...files, "videos/first.ts": `import x from "lodash";\nexport default x;\n` };
    expect(await bundle(esbuild, tree(missing, {}), "videos/index.ts", imports)).toMatchObject({
      _tag: "Left",
      left: [
        {
          code: "bundle-error",
          location: { file: "videos/first.ts", line: 1, col: 15 },
          message: 'cannot find the package "lodash" in node_modules or the workspace packages',
        },
      ],
    });
  });
});

describe("resolvePackage", () => {
  test("finds a workspace package by name and its export", async () => {
    await using _run = await videoRun(await pageEngine());
    const workspace = tree(
      {
        "pnpm-workspace.yaml": "packages:\n  - packages/*\n",
        "packages/kit/package.json": JSON.stringify({ name: "example-kit", exports: { ".": "./index.ts" } }),
        "packages/other/package.json": JSON.stringify({ name: "other" }),
      },
      { packages: ["other", "kit"] },
    );
    expect(await resolvePackage(workspace, "example-kit", "fixtures/a/index.ts")).toBe("packages/kit/index.ts");
    expect(await resolvePackage(workspace, "missing", "fixtures/a/index.ts")).toBeNull();
  });

  test("an exports target that is a list, and a main with no exports or module", async () => {
    await using _run = await videoRun(await pageEngine());
    const t = tree(
      {
        "node_modules/listed/package.json": JSON.stringify({
          name: "listed",
          exports: { ".": ["./first.js", "./second.js"], "./theme": { import: ["./theme.mjs"] } },
        }),
        "node_modules/plain/package.json": JSON.stringify({ name: "plain", main: "./main.cjs" }),
      },
      {},
    );
    expect(await resolvePackage(t, "listed", "index.ts")).toBe("node_modules/listed/first.js");
    expect(await resolvePackage(t, "listed/theme", "index.ts")).toBe("node_modules/listed/theme.mjs");
    expect(await resolvePackage(t, "plain", "index.ts")).toBe("node_modules/plain/main.cjs");
  });

  test("a package that gives no target is an error naming its package.json, as is a bad exports", async () => {
    await using _run = await videoRun(await pageEngine());
    const t = tree(
      {
        "node_modules/empty/package.json": JSON.stringify({ name: "empty" }),
        "node_modules/broken/package.json": JSON.stringify({ name: "broken", exports: { ".": 3 } }),
      },
      {},
    );
    await expect(resolvePackage(t, "empty", "index.ts")).rejects.toThrow(
      `node_modules/empty/package.json gives no target for "."`,
    );
    await expect(resolvePackage(t, "broken", "index.ts")).rejects.toThrow(
      /node_modules\/broken\/package\.json: exports:/,
    );
  });
});

describe("packages of a nested video", () => {
  test("a video in a section finds its packages: node_modules of the repository, and the workspace packages", async () => {
    await using _run = await videoRun(await pageEngine());
    const t = tree(
      {
        "pnpm-workspace.yaml": "packages:\n  - packages/*\n",
        "packages/kit/package.json": JSON.stringify({ name: "example-kit", exports: { ".": "./index.ts" } }),
        "node_modules/lib/package.json": JSON.stringify({ name: "lib", module: "lib.js" }),
      },
      { packages: ["kit"] },
    );
    const importer = "02-basics/01-rows/index.ts";
    expect(await resolvePackage(t, "example-kit", importer)).toBe("packages/kit/index.ts");
    expect(await resolvePackage(t, "lib", importer)).toBe("node_modules/lib/lib.js");
  });
});

describe("a package that is a link (#1072)", () => {
  const linked = {
    "index.ts": `import { logo } from "kit";\nexport default logo;\n`,
    "kit/package.json": JSON.stringify({ name: "kit", exports: "./index.ts" }),
    "kit/index.ts": `export const logo = "logo";\n`,
    "node_modules/kit/package.json": JSON.stringify({ name: "kit", exports: "./index.ts" }),
    "node_modules/kit/index.ts": `export const logo = "logo";\n`,
  };

  test("a link to a folder in the repository has the real path of the folder, and the bundle names its package", async () => {
    await using _run = await videoRun(await pageEngine());
    const t: Tree = {
      ...tree(linked, {}),
      real: (folder) => Promise.resolve(folder === "node_modules/kit" ? "kit" : null),
    };
    expect(await resolvePackage(t, "kit", "index.ts")).toBe("kit/index.ts");
    const out = await bundleWorkspace(esbuild, t, "repository", "index.ts");
    if (out._tag !== "Right") throw new Error("the bundle failed");
    expect(out.right.inputs.toSorted()).toEqual(["index.ts", "kit/index.ts"]);
  });

  test("a package with no real folder in the repository keeps node_modules/<name>/<path>", async () => {
    await using _run = await videoRun(await pageEngine());
    const t: Tree = { ...tree(linked, {}), real: () => Promise.resolve(null) };
    expect(await resolvePackage(t, "kit", "index.ts")).toBe("node_modules/kit/index.ts");
    const out = await bundleWorkspace(esbuild, t, "repository", "index.ts");
    if (out._tag !== "Right") throw new Error("the bundle failed");
    expect(out.right.inputs.toSorted()).toEqual(["index.ts", "node_modules/kit/index.ts"]);
  });
});

describe("the import of a file (#1127)", () => {
  test("is its asset: the file by its path from the root of the tree, and an input of the bundle", async () => {
    await using _run = await videoRun(await pageEngine());
    const t = tree(
      {
        "video/index.ts": `import logo from "./pictures/logo.svg";\nexport default logo;\n`,
        "video/pictures/logo.svg": "<svg/>",
      },
      {},
    );
    const out = await bundledTree(t, "video/index.ts");
    expect(out.inputs.toSorted()).toEqual(["video/index.ts", "video/pictures/logo.svg"]);
    const module: unknown = await import(`data:text/javascript,${encodeURIComponent(entryCode(out))}`);
    const logo: unknown = typeof module === "object" && module != null ? Reflect.get(module, "default") : undefined;
    expect(isAsset(logo)).toBe(true);
    expect(logo).toEqual(fileAsset("video/pictures/logo.svg"));
  });

  test("a file that is not there is an error at the line of its import, with the fix", async () => {
    await using _run = await videoRun(await pageEngine());
    const t = tree(
      {
        "video/index.ts": `export const a = 1;\nimport gone from "./pictures/gone.png";\nexport default gone;\n`,
      },
      {},
    );
    const out = await bundle(esbuild, t, "video/index.ts", imports);
    expect(out).toMatchObject({
      _tag: "Left",
      left: [
        {
          code: "import-missing",
          message: 'no file "./pictures/gone.png" (looked for video/pictures/gone.png)',
          location: { file: "video/index.ts", line: 2 },
          hint: expect.stringContaining("add the file, or correct the path"),
        },
      ],
    });
  });

  test("a file that is neither a module nor a file of a scene is an error at its import", async () => {
    await using _run = await videoRun(await pageEngine());
    const t = tree(
      {
        "video/index.ts": `import notes from "./notes.txt";\nexport default notes;\n`,
        "video/notes.txt": "notes",
      },
      {},
    );
    const out = await bundle(esbuild, t, "video/index.ts", imports);
    expect(out).toMatchObject({
      _tag: "Left",
      left: [
        {
          code: "import-kind",
          message: '"./notes.txt" is not a module or a file that aula loads',
          location: { file: "video/index.ts", line: 1 },
          hint: expect.stringContaining("png, jpg"),
        },
      ],
    });
  });
});

describe("bundleWorkspace & linkBundle", () => {
  test("a tree with no entry module is an error that names it", async () => {
    await using _run = await videoRun(await pageEngine());
    await expect(
      bundleWorkspace(esbuild, tree({ "a/video.ts": "" }, { "": ["a"] }), "repo", "video.ts"),
    ).rejects.toThrow("no video.ts in repo");
  });

  test("produces a canonical WorkspaceBundle with placeholder externals and links to concrete URLs without touching user strings", async () => {
    await using _run = await videoRun(await pageEngine());
    const t = tree(
      {
        "index.ts": `import demo from "./01-demo/index.ts";\nexport default demo;\n`,
        "01-demo/index.ts": [
          `import { AulaVideo, m } from "@beff/aula";`,
          `const note = 'example: import { AulaVideo } from "@beff/aula"';`,
          `export default AulaVideo({ thumbnail: () => import("./thumbnail.ts"), id: "demo", music: false, title: note, chapters: [] });`,
        ].join("\n"),
        "01-demo/thumbnail.ts": `import { AulaThumbnail, m } from "@beff/aula";\nexport default AulaThumbnail(() => m.Circle());\n`,
      },
      {},
    );
    const out = await bundleWorkspace(esbuild, t, "course", "index.ts");
    expect(out._tag).toBe("Right");
    if (out._tag !== "Right") return;
    expect(out.right.bundle.name).toBe("course");
    const code = entryCode(out.right.bundle);
    expect(code).toContain(JSON.stringify(PROVIDED_IMPORTS["@beff/aula"]));
    expect(out.right.inputs).toContain("01-demo/index.ts");

    const linked = getEngine(tested).site.linkBundle(code, [
      ["@beff/aula", "https://pages.test/assets/aula-1234abcd.js"],
      ["@beff/aula-method", "https://pages.test/assets/aula-method-1234abcd.js"],
    ]);
    expect(linked).toContain(`from "https://pages.test/assets/aula-1234abcd.js"`);
    expect(linked).not.toContain(JSON.stringify(PROVIDED_IMPORTS["@beff/aula"]));
    // User string literal mentioning "@beff/aula" stays untouched.
    expect(linked).toContain('import { AulaVideo } from "@beff/aula"');
    // Line count is unchanged, preserving source-map line alignment.
    expect(linked.split("\n").length).toBe(code.split("\n").length);
  });
});
