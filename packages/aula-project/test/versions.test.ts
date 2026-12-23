// The three aula packages have one version (#1651): a temporary repository with written
// `node_modules/@beff/*/package.json` files.
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import { type AssetsCapability, Problems, type RunStorageCapability, settled } from "aula-engine";
import { videoRun } from "@beff/aula";
import { pageEngine } from "aula-engine/test";
import type { FsCapability } from "aula-voice/program";
import { oneVersion } from "../src/versions.ts";

const tested = await pageEngine();
const files = Capabilities.create<AssetsCapability | FsCapability | RunStorageCapability>({
  ...tested,
  fs: { ...fs, existsSync, statSync, readFileSync, realpathSync },
});

/** A temporary folder with the packages `versions` (name to version) in `node_modules/`. */
async function installed(versions: Readonly<Record<string, string>>) {
  const temp = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-versions-"));
  for (const [name, version] of Object.entries(versions)) {
    const folder = path.join(temp.path, "node_modules", name);
    await fs.mkdir(folder, { recursive: true });
    await fs.writeFile(path.join(folder, "package.json"), JSON.stringify({ name, version }));
  }
  return temp;
}

/** The diagnostics that `oneVersion` throws, or nothing. */
async function mismatch(repository: string, cli: string) {
  const ran = await settled(oneVersion(files, repository, cli));
  if (ran._tag === "Right") return undefined;
  if (ran.left instanceof Problems) return ran.left.diagnostics;
  throw ran.left;
}

test("the packages in a parent folder of the repository are found", async () => {
  await using _run = await videoRun(await pageEngine());
  await using temp = await installed({ "@beff/aula": "0.32.0" });
  const repository = path.join(temp.path, "videos", "en");
  await fs.mkdir(repository, { recursive: true });
  expect((await mismatch(repository, "0.33.0"))?.[0]?.code).toBe("version-mismatch");
});

test("a package that is not there is not compared", async () => {
  await using _run = await videoRun(await pageEngine());
  await using temp = await installed({ "@beff/aula": "0.33.0" });
  expect(await mismatch(temp.path, "0.33.0")).toBeUndefined();
  await using none = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-versions-"));
  expect(await mismatch(none.path, "0.33.0")).toBeUndefined();
});
