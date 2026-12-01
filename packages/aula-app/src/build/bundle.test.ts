import * as esbuild from "esbuild-wasm";
import { describe, expect, test } from "vitest";

import { type Bundle, bundle, projectModules, resolvePackage, type Tree } from "@beff/aula-cli/src/bundle.ts";
import { original, registerSourceMap } from "./callsites.ts";

/** A checkout in memory. */
const tree = (files: Record<string, string>, folders: Record<string, string[]> = {}): Tree => ({
  read: (path) => Promise.resolve(files[path] ?? null),
  list: (folder) => Promise.resolve(folders[folder] ?? []),
});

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

describe("projectModules", () => {
  test("the index.ts of the folder, then the index.ts of each subfolder", async () => {
    const folder = tree(
      { "index.ts": "", "b/index.ts": "", "a/index.ts": "", "notes/notes.md": "", "a/c/index.ts": "" },
      { "": ["notes", "b", "a"], a: ["c"] },
    );
    expect(await projectModules(folder)).toEqual(["index.ts", "a/index.ts", "b/index.ts"]);
    expect(await projectModules(tree({}))).toEqual([]);
  });
});
