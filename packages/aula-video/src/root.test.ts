// The `aula.json` lookup (#1427): from the folder given up its parents, the nearest
// `aula.json` wins; the walk stops after the first folder with a `.git` (checked after that
// folder's own `aula.json`) or at the filesystem root. Each test builds its folders in a
// temporary folder, with the file capability of Node.
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import { Problems } from "./diagnostics.ts";
import { attempt } from "./pool.ts";
import type { FsCapability } from "./node.ts";
import { declaredRoot } from "./root.ts";

const capabilities = Capabilities.create<FsCapability>({
  fs: { ...fs, existsSync, statSync, readFileSync },
});

/** A temporary base folder with `dirs` (relative) made and `files` (relative path, text)
 * written. The caller disposes it (`await using`). */
async function base(files: ReadonlyMap<string, string>, dirs: readonly string[] = []) {
  const temp = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-root-"));
  for (const dir of dirs) await fs.mkdir(path.join(temp.path, dir), { recursive: true });
  for (const [file, text] of files) {
    const at = path.join(temp.path, file);
    await fs.mkdir(path.dirname(at), { recursive: true });
    await fs.writeFile(at, text);
  }
  return temp;
}

test("found at the folder given, and at a parent", async () => {
  await using temp = await base(new Map([["aula.json", `{"root": "."}`]]));
  const repo = temp.path;
  expect(await declaredRoot(capabilities, repo, repo)).toEqual({
    folder: repo,
    file: path.join(repo, "aula.json"),
    root: repo,
  });
  expect(await declaredRoot(capabilities, repo, path.join(repo, "videos/intro"))).toEqual({
    folder: repo,
    file: path.join(repo, "aula.json"),
    root: repo,
  });
});

test("the nearest aula.json wins", async () => {
  await using temp = await base(
    new Map([
      ["aula.json", `{"root": "."}`],
      ["grp/aula.json", `{"root": "."}`],
    ]),
  );
  const repo = temp.path;
  expect(await declaredRoot(capabilities, repo, path.join(repo, "grp/v"))).toEqual({
    folder: path.join(repo, "grp"),
    file: path.join(repo, "grp/aula.json"),
    root: path.join(repo, "grp"),
  });
});

test("the walk stops after the first folder with a .git, and at the filesystem root", async () => {
  await using temp = await base(new Map([["aula.json", `{"root": "."}`]]), ["repo/.git", "repo/sub/deep"]);
  // The aula.json above the .git folder is never consulted.
  expect(await declaredRoot(capabilities, temp.path, path.join(temp.path, "repo/sub/deep"))).toBeNull();
  // Nothing anywhere: the walk ends at the filesystem root.
  await using empty = await base(new Map(), ["x/y"]);
  expect(await declaredRoot(capabilities, empty.path, path.join(empty.path, "x/y"))).toBeNull();
});

test("an aula.json in the folder with the .git is read before the walk stops there", async () => {
  await using temp = await base(new Map([["repo/aula.json", `{"root": "."}`]]), ["repo/.git"]);
  const repo = path.join(temp.path, "repo");
  expect(await declaredRoot(capabilities, temp.path, repo)).toEqual({
    folder: repo,
    file: path.join(repo, "aula.json"),
    root: repo,
  });
});

test('root is resolved from the folder of the file: ".", ".." and a subfolder', async () => {
  await using temp = await base(
    new Map([
      ["aula.json", `{"root": "sub"}`],
      ["grp/aula.json", `{"root": ".."}`],
      ["plain/aula.json", `{"root": "./"}`],
    ]),
  );
  const repo = temp.path;
  expect((await declaredRoot(capabilities, repo, path.join(repo, "other")))?.root).toBe(path.join(repo, "sub"));
  expect((await declaredRoot(capabilities, repo, path.join(repo, "grp/v")))?.root).toBe(repo);
  expect((await declaredRoot(capabilities, repo, path.join(repo, "plain")))?.root).toBe(path.join(repo, "plain"));
});

test("a trailing slash or a . segment of the folder given resolves the same", async () => {
  await using temp = await base(new Map([["aula.json", `{"root": "."}`]]));
  const repo = temp.path;
  expect((await declaredRoot(capabilities, repo, `${repo}/./videos/`))?.root).toBe(repo);
  expect((await declaredRoot(capabilities, repo, path.join(repo, "videos/../intro")))?.folder).toBe(repo);
});

/** The `bad-aula-json` diagnostics of the `aula.json` of `text` in a temporary base. */
async function badOf(text: string) {
  await using temp = await base(new Map([["aula.json", text]]));
  const result = await attempt(declaredRoot(capabilities, temp.path, path.join(temp.path, "v")));
  if (result._tag === "Right") throw new Error("declaredRoot did not throw");
  if (!(result.left instanceof Problems)) throw result.left;
  return result.left.diagnostics;
}

test("a malformed aula.json is bad-aula-json, before anything runs", async () => {
  expect(await badOf("not json")).toEqual([
    expect.objectContaining({ severity: "error", code: "bad-aula-json", message: "aula.json: invalid JSON" }),
  ]);
  expect(await badOf(`["."]`)).toEqual([
    expect.objectContaining({ message: `aula.json: expected {"root": "<folder>"}` }),
  ]);
  expect(await badOf(`{}`)).toEqual([expect.objectContaining({ message: `aula.json: missing "root"` })]);
  expect(await badOf(`{"root": 3}`)).toEqual([
    expect.objectContaining({ message: `aula.json: "root" must be a string` }),
  ]);
  expect(await badOf(`{"root": ".", "extra": 1}`)).toEqual([
    expect.objectContaining({ message: `aula.json: unexpected field "extra"` }),
  ]);
});

test("a valid aula.json with only whitespace around it", async () => {
  await using temp = await base(new Map([["aula.json", `\n {"root": "."} \n`]]));
  expect((await declaredRoot(capabilities, temp.path, path.join(temp.path, "v")))?.root).toBe(temp.path);
});
