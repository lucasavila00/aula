import * as esbuild from "esbuild-wasm";
import { describe, expect, test } from "vitest";

import {
  type Bundle,
  bundle,
  bundleWorkspace,
  hasDefaultExport,
  linkBundle,
  projectModules,
  PROVIDED_IMPORTS,
  resolvePackage,
  type Tree,
} from "@beff/aula-bundle";
import { original, registerSourceMap } from "./frames.ts";

/** A checkout in memory. */
const tree = (files: Record<string, string>, folders: Record<string, string[]> = {}): Tree => ({
  read: (path) => Promise.resolve(files[path] ?? null),
  list: (folder) => Promise.resolve(folders[folder] ?? []),
});

/** Minimal project module body for discovery tests (default export, not a real defineProject). */
const PROJECT = "export default {};\n";

const files = {
  "videos/index.ts": [
    `import { defineProject } from "@beff/aula";`,
    `import first from "./first.ts";`,
    `export default defineProject({ title: "T", chapters: [first] });`,
  ].join("\n"),
  "videos/first.ts": [
    `import { kit } from "example-kit";`,
    `import { helper } from "../shared/helper";`,
    `type Unused = { a: number };`,
    `export default function first(x: number): number {`,
    `  return helper(x) + kit.size;`,
    `}`,
  ].join("\n"),
  "shared/helper.ts": `export const helper = (x: number): number => {\n  throw new Error("boom " + String(x));\n};\n`,
};

/** The bundle of `entry`; a Left fails the test. */
async function bundled(t: Tree, entry: string): Promise<Bundle> {
  const out = await bundle(esbuild, t, entry, imports);
  expect(out._tag).toBe("Right");
  return out._tag === "Right" ? out.right : { code: "", map: "", inputs: [] };
}

const imports = { "@beff/aula": "https://pages.test/assets/aula.js", "example-kit": "blob:https://pages.test/kit" };

describe("bundle", () => {
  test("follows relative imports, strips types and keeps the import map external", async () => {
    const out = await bundled(tree(files), "videos/index.ts");
    expect(out.code).toContain(`from "https://pages.test/assets/aula.js"`);
    expect(out.code).toContain(`from "blob:https://pages.test/kit"`);
    expect(out.code).not.toContain("Unused");
    expect(out.code).toContain("sourceMappingURL=data:application/json;base64,");
    for (const file of ["shared/helper.ts", "videos/first.ts", "videos/index.ts"]) {
      expect(out.map).toContain(`"tree:${file}"`);
    }
    expect(out.inputs.toSorted()).toEqual(["shared/helper.ts", "videos/first.ts", "videos/index.ts"]);
  });

  test("maps a bundle place back to the original file, line and column", async () => {
    const out = await bundled(tree(files), "videos/index.ts");
    const lines = out.code.split("\n");
    const line = lines.findIndex((l) => l.includes("throw new Error")) + 1;
    const column = (lines[line - 1] ?? "").indexOf("throw") + 1;
    registerSourceMap("blob:bundle", out.map, "tree:");
    expect(original("blob:bundle", line, column)).toEqual({ file: "shared/helper.ts", line: 2, column: 3 });
  });

  test("a syntax error names the original place", async () => {
    const broken = { ...files, "videos/first.ts": "export default (;\n" };
    expect(await bundle(esbuild, tree(broken), "videos/index.ts", imports)).toMatchInlineSnapshot(`
      {
        "_tag": "Left",
        "left": [
          {
            "code": "bundle-error",
            "location": {
              "col": 17,
              "file": "videos/first.ts",
              "line": 1,
            },
            "message": "Unexpected ";"",
            "related": [],
            "severity": "error",
            "stack": [],
          },
        ],
      }
    `);
  });

  test("a bare import resolves in node_modules, with the package's exports", async () => {
    const other = {
      ...files,
      "videos/first.ts": `import { x } from "@scope/lib/runtime";\nexport default x;\n`,
      "node_modules/@scope/lib/package.json": JSON.stringify({
        exports: { ".": "./index.js", "./runtime": { types: "./r.d.ts", import: "./esm/runtime.js" } },
      }),
      "node_modules/@scope/lib/esm/runtime.js": "export const x = 42;\n",
    };
    const out = await bundled(tree(other), "videos/index.ts");
    expect(out.code).toContain("42");
    const missing = { ...files, "videos/first.ts": `import x from "lodash";\nexport default x;\n` };
    expect(await bundle(esbuild, tree(missing), "videos/index.ts", imports)).toMatchInlineSnapshot(`
      {
        "_tag": "Left",
        "left": [
          {
            "code": "bundle-error",
            "location": {
              "col": 15,
              "file": "videos/first.ts",
              "line": 1,
            },
            "message": "cannot find the package "lodash" in node_modules or the workspace packages",
            "related": [],
            "severity": "error",
            "stack": [],
          },
        ],
      }
    `);
  });
});

describe("resolvePackage", () => {
  test("finds a workspace package by name and its export", async () => {
    const workspace = tree(
      {
        "pnpm-workspace.yaml": "packages:\n  - packages/*\n",
        "packages/kit/package.json": JSON.stringify({ name: "example-kit", exports: { ".": "./index.ts" } }),
        "packages/other/package.json": JSON.stringify({ name: "other" }),
      },
      { packages: ["other", "kit"] },
    );
    expect(await resolvePackage(workspace, "example-kit", "projects/a/index.ts")).toBe("packages/kit/index.ts");
    expect(await resolvePackage(workspace, "missing", "projects/a/index.ts")).toBeNull();
  });
});

/** A workspace of project folders: `index.ts` with a default export in each folder of `projects`,
 * and the subfolders of each folder, from the paths. */
const workspace = (projects: string[], others: string[] = []): Tree => {
  const indexes = Object.fromEntries(projects.map((folder) => [`${folder}/index.ts`, PROJECT]));
  const folders: Record<string, string[]> = {};
  for (const path of [...projects, ...others]) {
    const parts = path.split("/");
    parts.forEach((part, i) => {
      const parent = parts.slice(0, i).join("/");
      const list = (folders[parent] ??= []);
      if (!list.includes(part)) list.push(part);
    });
  }
  return tree(indexes, folders);
};
/** The modules of a workspace; a Left fails the test. */
const modules = async (t: Tree, root = "root"): Promise<string[]> => {
  const out = await projectModules(t, root);
  expect(out._tag).toBe("Right");
  return out._tag === "Right" ? out.right.map((p) => p.module.slice(0, -"/index.ts".length)) : [];
};

describe("projectModules", () => {
  test("the order prefix sorts by its number, then the name; no prefix comes last", async () => {
    const t = workspace(["b", "20-c", "010-f", "9-e", "a", "10-d", "2-z", "02-y"]);
    // Gaps are fine, 10- comes after 9-, and a tie of numbers goes by the name.
    expect(await modules(t)).toEqual(["02-y", "2-z", "9-e", "10-d", "010-f", "20-c", "a", "b"]);
  });

  test("a workspace with no prefix keeps the order of the folder names", async () => {
    expect(await modules(workspace(["c", "a", "B"]))).toEqual(["B", "a", "c"]);
  });

  test("the name has no prefix, and the section is the heading of its folder", async () => {
    const t = workspace(
      ["01-start-here", "02-basics/01-rows", "02-basics/02-moves", "03-rust-engine/01-scene-tree", "extras"],
      ["04-empty/notes", "node_modules/kit", ".git/hooks"],
    );
    expect(await projectModules(t, "course")).toEqual({
      _tag: "Right",
      right: [
        { module: "01-start-here/index.ts", name: "start-here" },
        { module: "02-basics/01-rows/index.ts", name: "rows", section: "Basics" },
        { module: "02-basics/02-moves/index.ts", name: "moves", section: "Basics" },
        { module: "03-rust-engine/01-scene-tree/index.ts", name: "scene-tree", section: "Rust engine" },
        { module: "extras/index.ts", name: "extras" },
      ],
    });
  });

  test("a section is one level deep, and node_modules and dot folders are skipped", async () => {
    const t = workspace(["a/b/c", "node_modules/kit", ".hidden", "s/.draft", "s/node_modules", "s/one"]);
    expect(await modules(t)).toEqual(["s/one"]);
  });

  test("an index.ts with only named exports is not a project (kit next to a playlist)", async () => {
    const t = tree(
      {
        "packages/my-kit/index.ts": `export { theme }; export const theme = {};\n`,
        "packages/my-kit/package.json": JSON.stringify({ name: "my-kit", exports: { ".": "./index.ts" } }),
        "videos/projects/demo/index.ts": PROJECT,
        "01-demo/index.ts": PROJECT,
        "named-only/index.ts": `export const theme = {};\n`,
      },
      {
        "": ["packages", "videos", "01-demo", "named-only"],
        packages: ["my-kit"],
        videos: ["projects"],
        "videos/projects": ["demo"],
      },
    );
    // Kits and other named-export modules are skipped; three-level paths are out of reach;
    // only 01-demo has a default export within the walk.
    expect(await modules(t)).toEqual(["01-demo"]);
    expect(await projectModules(t, "repo")).toEqual({
      _tag: "Right",
      right: [{ module: "01-demo/index.ts", name: "demo" }],
    });
  });

  test("hasDefaultExport matches export default and export { x as default }", () => {
    expect(hasDefaultExport("export default defineProject({});")).toBe(true);
    expect(hasDefaultExport("export { project as default };")).toBe(true);
    expect(hasDefaultExport("export { theme }; export * as kit from './kit.ts';")).toBe(false);
    expect(hasDefaultExport("")).toBe(false);
  });

  test("a root index.ts is the one project, named by the root without its prefix", async () => {
    const t = tree({ "index.ts": PROJECT, "a/index.ts": PROJECT }, { "": ["a"] });
    expect(await projectModules(t, "01-from-request-to-video")).toEqual({
      _tag: "Right",
      right: [{ module: "index.ts", name: "from-request-to-video" }],
    });
    expect(await projectModules(tree({}), "empty")).toEqual({ _tag: "Right", right: [] });
  });

  test("two projects with one name are an error that names both folders", async () => {
    const t = workspace(["01-rows", "basics/02-rows", "moves"]);
    expect(await projectModules(t, "root")).toEqual({
      _tag: "Left",
      left: [
        {
          severity: "error",
          code: "duplicate-project-name",
          message: "two projects have the name rows: 01-rows and basics/02-rows",
          hint: "the name of a project is its folder name without the order prefix: rename one of the folders",
          stack: [],
          related: [],
        },
      ],
    });
  });

  test("a project in a section finds its packages: node_modules of the root, and the workspace packages", async () => {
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

describe("bundleWorkspace & linkBundle", () => {
  test("an opened root index.ts with no default export is a clear not-a-project diagnostic", async () => {
    const t = tree({ "index.ts": `export const theme = {};\n` });
    const out = await bundleWorkspace(esbuild, t, "my-kit");
    expect(out._tag).toBe("Left");
    if (out._tag !== "Left") return;
    expect(out.left).toEqual([
      expect.objectContaining({
        code: "not-a-project",
        message: "index.ts is not an aula project (expected `export default defineProject(...)`)",
        location: expect.objectContaining({ file: "index.ts" }),
      }),
    ]);
  });

  test("produces a canonical WorkspaceBundle with placeholder externals and links to concrete URLs without touching user strings", async () => {
    const t = tree(
      {
        "01-demo/index.ts": [
          `import { defineProject } from "@beff/aula";`,
          `const note = 'example: import { defineProject } from "@beff/aula"';`,
          `export default defineProject({ title: note, chapters: [] });`,
        ].join("\n"),
      },
      { "": ["01-demo"] },
    );
    const out = await bundleWorkspace(esbuild, t, "course");
    expect(out._tag).toBe("Right");
    if (out._tag !== "Right") return;
    expect(out.right.bundle.name).toBe("course");
    expect(out.right.bundle.projects).toEqual([{ name: "demo", module: "01-demo/index.ts" }]);
    expect(out.right.bundle.code).toContain(JSON.stringify(PROVIDED_IMPORTS["@beff/aula"]));
    expect(out.right.inputs).toContain("01-demo/index.ts");

    const linked = linkBundle(out.right.bundle.code, {
      "@beff/aula": "https://pages.test/assets/1234abcd/aula.js",
      "@beff/aula-method": "https://pages.test/assets/1234abcd/aula-method.js",
    });
    expect(linked).toContain(`from "https://pages.test/assets/1234abcd/aula.js"`);
    expect(linked).not.toContain(JSON.stringify(PROVIDED_IMPORTS["@beff/aula"]));
    // User string literal mentioning "@beff/aula" stays untouched.
    expect(linked).toContain('import { defineProject } from "@beff/aula"');
    // Line count is unchanged, preserving source-map line alignment.
    expect(linked.split("\n").length).toBe(out.right.bundle.code.split("\n").length);
  });
});
