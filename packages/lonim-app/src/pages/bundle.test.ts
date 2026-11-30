import * as esbuild from "esbuild-wasm";
import { describe, expect, test } from "vitest";

import { bundle, BundleError, resolvePackage, type Tree } from "./bundle.ts";
import { original, registerSourceMap } from "./callsites.ts";

/** A checkout in memory. */
const tree = (files: Record<string, string>): Tree => ({ read: (path) => Promise.resolve(files[path] ?? null) });

const files = {
  "videos/index.ts": [
    `import { defineProject } from "@beff/lonim";`,
    `import first from "./first.ts";`,
    `export default defineProject({ title: "T", sections: [first] });`,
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

const imports = { "@beff/lonim": "https://pages.test/assets/lonim.js", "example-kit": "blob:https://pages.test/kit" };

describe("bundle", () => {
  test("follows relative imports, strips types and keeps the import map external", async () => {
    const out = await bundle(esbuild, tree(files), "videos/index.ts", imports);
    expect(out.code).toContain(`from "https://pages.test/assets/lonim.js"`);
    expect(out.code).toContain(`from "blob:https://pages.test/kit"`);
    expect(out.code).not.toContain("Unused");
    expect(out.code).toContain("sourceMappingURL=data:application/json;base64,");
    expect((JSON.parse(out.map) as { sources: string[] }).sources.toSorted()).toEqual([
      "tree:shared/helper.ts",
      "tree:videos/first.ts",
      "tree:videos/index.ts",
    ]);
  });

  test("maps a bundle place back to the original file, line and column", async () => {
    const out = await bundle(esbuild, tree(files), "videos/index.ts", imports);
    const lines = out.code.split("\n");
    const line = lines.findIndex((l) => l.includes("throw new Error")) + 1;
    const column = (lines[line - 1] ?? "").indexOf("throw") + 1;
    registerSourceMap("blob:bundle", out.map, "tree:");
    expect(original("blob:bundle", line, column)).toEqual({ file: "shared/helper.ts", line: 2, column: 3 });
  });

  test("a syntax error names the original place", async () => {
    const broken = { ...files, "videos/first.ts": "export default (;\n" };
    const error = await bundle(esbuild, tree(broken), "videos/index.ts", imports).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BundleError);
    expect(String(error)).toMatch(/^BundleError: videos\/first\.ts:1:17: /);
  });

  test("a bare import outside the import map is an error", async () => {
    const other = { ...files, "videos/first.ts": `import x from "lodash";\nexport default x;\n` };
    await expect(bundle(esbuild, tree(other), "videos/index.ts", imports)).rejects.toThrow(/cannot import "lodash"/);
  });
});

describe("resolvePackage", () => {
  test("finds a workspace package by name and its export", async () => {
    const checkout = tree({
      "pnpm-workspace.yaml": "packages:\n  - packages/*\n",
      "packages/kit/package.json": JSON.stringify({ name: "example-kit", exports: { ".": "./index.ts" } }),
      "packages/other/package.json": JSON.stringify({ name: "other" }),
    });
    const list = (folder: string): Promise<string[]> => Promise.resolve(folder === "packages" ? ["other", "kit"] : []);
    expect(await resolvePackage(checkout, list, "example-kit")).toBe("packages/kit/index.ts");
    await expect(resolvePackage(checkout, list, "missing")).rejects.toThrow(/cannot find the package "missing"/);
  });
});
