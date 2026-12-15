import { spawnSync } from "node:child_process";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { expect, test } from "vitest";

const CLI = fileURLToPath(new URL("../src/cli.ts", import.meta.url));

/** Each file of the cache folder, with its size and the time of its last write. */
async function entries(folder: string): Promise<Map<string, string>> {
  const files = new Map<string, string>();
  for (const name of await fs.readdir(folder, { recursive: true })) {
    const stat = await fs.stat(path.join(folder, name));
    if (stat.isFile()) files.set(name, `${stat.size} ${stat.mtimeMs}`);
  }
  return files;
}

/** `aula --version` with `folder` as the temp folder, and no NODE_COMPILE_CACHE: the CLI turns the
 * cache on itself, in the temp folder. */
function version(folder: string): void {
  const { NODE_COMPILE_CACHE: _, ...env } = process.env;
  const run = spawnSync(process.execPath, [CLI, "--version"], { env: { ...env, TMPDIR: folder }, encoding: "utf8" });
  expect(run.stderr).toBe("");
  expect(run.status).toBe(0);
}

test("the CLI keeps its compiled modules in Node's compile cache, and a second run reads them", async () => {
  await using folder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-compile-cache-"));
  const cache = path.join(folder.path, "node-compile-cache");
  version(folder.path);
  const first = await entries(cache);
  // The CLI and the modules that it imports, each one with its code without types and its V8 code.
  expect(first.size).toBeGreaterThan(20);
  version(folder.path);
  // Every module was in the cache: the second run wrote no file.
  expect(await entries(cache)).toEqual(first);
});
