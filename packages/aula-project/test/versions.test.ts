// The three aula packages have one version (#1651): a temporary root with written
// `node_modules/@beff/*/package.json` files.
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import { Problems } from "aula-engine";
import type { FsCapability } from "aula-voice/node";
import { attempt } from "../src/pool.ts";
import { oneVersion } from "../src/versions.ts";

const files = Capabilities.create<FsCapability>({ fs: { ...fs, existsSync, statSync, readFileSync } });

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
async function mismatch(root: string, cli: string) {
  const ran = await attempt(oneVersion(files, root, cli));
  if (ran._tag === "Right") return undefined;
  if (ran.left instanceof Problems) return ran.left.diagnostics;
  throw ran.left;
}

test("the same versions do not throw", async () => {
  await using root = await installed({
    "@beff/aula": "0.33.0",
    "@beff/aula-cli": "0.33.0",
    "@beff/aula-method": "0.33.0",
  });
  expect(await mismatch(root.path, "0.33.0")).toBeUndefined();
});

test("another version of @beff/aula or of @beff/aula-method is version-mismatch, with the three versions", async () => {
  await using aula = await installed({ "@beff/aula": "0.33.0", "@beff/aula-method": "0.35.0" });
  expect(await mismatch(aula.path, "0.35.0")).toMatchInlineSnapshot(`
    [
      {
        "code": "version-mismatch",
        "hint": "install the three at one version, for example pnpm add @beff/aula@0.35.0 @beff/aula-cli@0.35.0 @beff/aula-method@0.35.0",
        "message": "the aula packages have different versions: @beff/aula 0.33.0, @beff/aula-cli 0.35.0, @beff/aula-method 0.35.0",
        "related": [],
        "severity": "error",
        "stack": [],
      },
    ]
  `);
  // The hint gives the highest version of the three.
  await using method = await installed({ "@beff/aula": "0.33.0", "@beff/aula-method": "0.36.0" });
  const [found] = (await mismatch(method.path, "0.33.0")) ?? [];
  expect(found?.code).toBe("version-mismatch");
  expect(found?.message).toContain("@beff/aula-method 0.36.0");
  expect(found?.hint).toContain("pnpm add @beff/aula@0.36.0 @beff/aula-cli@0.36.0 @beff/aula-method@0.36.0");
});

test("the packages in a parent folder of the root are found", async () => {
  await using temp = await installed({ "@beff/aula": "0.32.0" });
  const root = path.join(temp.path, "videos", "en");
  await fs.mkdir(root, { recursive: true });
  expect((await mismatch(root, "0.33.0"))?.[0]?.code).toBe("version-mismatch");
});

test("a package that is not there is not compared", async () => {
  await using temp = await installed({ "@beff/aula": "0.33.0" });
  expect(await mismatch(temp.path, "0.33.0")).toBeUndefined();
  await using none = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-versions-"));
  expect(await mismatch(none.path, "0.33.0")).toBeUndefined();
});
