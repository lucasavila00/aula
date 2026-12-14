// The two files of the package that the CLI reads (`package.ts`), parsed with Beff: the
// list of the files the npm package ships one time (`web/shared.json`, written by the
// build) and the version of the CLI's own package.json.
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import type { FsCapability } from "@beff/aula-video/node";
import { cliVersion, sharedFiles } from "../src/package.ts";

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

test("sharedFiles reads the list the build wrote, and none in a checkout", async () => {
  await using listed = await base(new Map([["web/shared.json", JSON.stringify({ "web/a.js": "src/a.js" })]]));
  expect(await sharedFiles(capabilities, pathToFileURL(`${listed.path}/`))).toEqual({ "web/a.js": "src/a.js" });
  await using plain = await base(new Map());
  expect(await sharedFiles(capabilities, pathToFileURL(`${plain.path}/`))).toEqual({});
});

test("a shared.json that is not a record of strings throws naming it", async () => {
  await using temp = await base(new Map([["web/shared.json", JSON.stringify({ "web/a.js": 3 })]]));
  await expect(sharedFiles(capabilities, pathToFileURL(`${temp.path}/`))).rejects.toThrow(
    "web/shared.json: (web/a.js) expected string, received: 3",
  );
});

test("cliVersion reads the version of the package.json next to the root, else of aula-cli", async () => {
  await using published = await base(new Map([["package.json", JSON.stringify({ version: "1.2.3" })]]));
  expect(await cliVersion(capabilities, pathToFileURL(`${published.path}/src/`))).toBe("1.2.3");
  await using checkout = await base(new Map([["aula-cli/package.json", JSON.stringify({ version: "4.5.6" })]]));
  expect(await cliVersion(capabilities, pathToFileURL(`${checkout.path}/aula-cli-src/`))).toBe("4.5.6");
});

test("a package.json with no string version throws naming it", async () => {
  await using temp = await base(new Map([["package.json", JSON.stringify({ version: 3 })]]));
  await expect(cliVersion(capabilities, pathToFileURL(`${temp.path}/src/`))).rejects.toThrow(
    /package\.json: \(version\) expected string, received: 3/,
  );
});
