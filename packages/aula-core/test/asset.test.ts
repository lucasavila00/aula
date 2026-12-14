// The rule of every module loader of aula for an imported file (#1127): the module of the file,
// and the place of an import.
import { expect, test } from "vitest";

import { assetModule, fileAsset, importAt, isAsset, isAssetFile } from "../src/asset.ts";

/** The default export of the module of `source`. */
async function defaultOf(source: string): Promise<unknown> {
  const module: unknown = await import(`data:text/javascript,${encodeURIComponent(source)}`);
  return typeof module === "object" && module != null ? Reflect.get(module, "default") : undefined;
}

test("the module of a file gives the asset of the file, as fileAsset makes it", async () => {
  const file = '/videos/a "b"/pictures/logo.svg';
  const made = await defaultOf(assetModule(file));
  expect(isAsset(made)).toBe(true);
  expect(made).toEqual(fileAsset(file));
  expect(Object.isFrozen(made)).toBe(true);
});

test("only an imported file is an asset", () => {
  expect(isAsset(fileAsset("a.png"))).toBe(true);
  expect(isAsset("a.png")).toBe(false);
  expect(isAsset({ file: "a.png" })).toBe(false);
  expect(isAsset(null)).toBe(false);
});

test("the files of a scene are found by their extension, in any case", () => {
  expect(["a.png", "b/C.JPG", "d.ttf", "e.mp4"].every(isAssetFile)).toBe(true);
  expect(["a.ts", "notes.txt", "png", ".png"].some(isAssetFile)).toBe(false);
});

test("the place of an import is the line and the column of its specifier", () => {
  const source = `import { m } from "@beff/aula";\nimport logo from './logo.svg';\nimport shot from "./shot.png";\n`;
  expect(importAt(source, "./logo.svg")).toEqual({ line: 2, col: 18 });
  expect(importAt(source, "./shot.png")).toEqual({ line: 3, col: 18 });
  expect(importAt(source, "./gone.png")).toBeUndefined();
});
