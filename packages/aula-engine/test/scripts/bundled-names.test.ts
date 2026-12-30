// The names of the files of the web apps (ADR 44).
import { createHash } from "node:crypto";

import { expect, test } from "vitest";

import { namedFiles } from "../../scripts/bundled-names.ts";

/** The names and the texts of an entry file, a chunk and a chapter with the text `chapter`. */
const named = (chapter: string) =>
  namedFiles([
    { path: "index-AAAAAAAA.js", content: 'import "./chunk-BBBBBBBB.js";\n' },
    { path: "chunk-BBBBBBBB.js", content: '() => import("./a/one-CCCCCCCC.js");\n' },
    { path: "a/one-CCCCCCCC.js", content: chapter },
  ]).map(({ path, text }) => ({ path, text: text ?? "" }));

/** `path` has the hash of `text`. */
const hasHashOf = (path: string, text: string): boolean =>
  path.endsWith(`-${createHash("sha256").update(text).digest("hex").slice(0, 8)}.js`);

test("a file names the other files by the hash of their final text", () => {
  const [index, chunk, one] = named("export default 1;\n");
  for (const file of [index, chunk, one]) expect(hasHashOf(file?.path ?? "", file?.text ?? "")).toBe(true);
  expect(index?.text).toBe(`import "./${chunk?.path ?? ""}";\n`);
  expect(chunk?.text).toBe(`() => import("./${one?.path ?? ""}");\n`);
});

test("files that import each other get new names together", () => {
  const circle = (rest: string) => named(`import "../chunk-BBBBBBBB.js";${rest}\n`);
  const before = circle("");
  const after = circle("//");
  for (const [index, { path }] of after.entries()) expect(path).not.toBe(before[index]?.path);
  const [entry, chunk, one] = after;
  expect(chunk?.text).toBe(`() => import("./${one?.path ?? ""}");\n`);
  expect(one?.text).toBe(`import "../${chunk?.path ?? ""}";//\n`);
  // The names come from the content: the files with their last names keep them.
  expect(namedFiles(after.map(({ path, text }) => ({ path, content: text })))).toEqual(after);
  // The entry is not in the circle: its name has the hash of its text.
  expect(hasHashOf(entry?.path ?? "", entry?.text ?? "")).toBe(true);
});

test("a file with no hash of a bundler in its name is an error", () => {
  expect(() => namedFiles([{ path: "index.js", content: "" }])).toThrow("the file index.js of the bundle has no hash");
});
