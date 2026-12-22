// The version of the package.json of aula (`package.ts`), parsed with Beff.
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import type { FsCapability } from "aula-voice/node";
import { cliVersion } from "../src/package.ts";

const capabilities = Capabilities.create<FsCapability>({ fs: { ...fs, existsSync, statSync, readFileSync } });

/** A temporary package folder with `files` (relative path, text) written under it. */
async function base(files: ReadonlyMap<string, string>) {
  const temp = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-package-"));
  for (const [file, text] of files) {
    const at = path.join(temp.path, file);
    await fs.mkdir(path.dirname(at), { recursive: true });
    await fs.writeFile(at, text);
  }
  return temp;
}

test("cliVersion reads the version of the package.json next to `dist/`, else of aula-cli", async () => {
  await using published = await base(new Map([["package.json", JSON.stringify({ version: "1.2.3" })]]));
  expect(await cliVersion(capabilities, pathToFileURL(`${published.path}/src/`))).toBe("1.2.3");
  await using checkout = await base(new Map([["aula-cli/package.json", JSON.stringify({ version: "4.5.6" })]]));
  expect(await cliVersion(capabilities, pathToFileURL(`${checkout.path}/aula-cli/`))).toBe("4.5.6");
});

test("a package.json with no string version throws naming it", async () => {
  await using temp = await base(new Map([["package.json", JSON.stringify({ version: 3 })]]));
  await expect(cliVersion(capabilities, pathToFileURL(`${temp.path}/src/`))).rejects.toThrow(
    /package\.json: \(version\) expected string, received: 3/,
  );
});
