// The package ships each file one time (share.ts), and the CLI reads every file of the web
// builds from the copy that stays (`packageFile`).
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import type { FsCapability } from "../src/capabilities.ts";
import { packageFile, sharedFiles } from "../src/package.ts";
import { shareCopies } from "./share.ts";

const FILES: Record<string, string> = {
  "src/cli.js": "the CLI",
  "src/generated/aula.core.wasm": "the engine",
  "src/generated/tagger.bin": "the tagger",
  "web/app/index.html": "the app page",
  "web/app/assets/aula.core-Bt1.wasm": "the engine",
  "web/app/assets/tagger-Ed1.bin": "the tagger",
  "web/app/assets/esbuild-Ba1.wasm": "esbuild",
  "web/app/assets/run-B2.js": "the app's run",
  "web/site/index.html": "the site page",
  "web/site/assets/aula.core-Bt1.wasm": "the engine",
  "web/site/assets/esbuild-Ba1.wasm": "esbuild",
  "web/site/assets/run-Cx.js": "the site's run",
};

test("each file of the web builds reads the same bytes after the package keeps one copy of each", async () => {
  await using folder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-share-"));
  for (const [file, text] of Object.entries(FILES)) {
    await fs.mkdir(path.dirname(path.join(folder.path, file)), { recursive: true });
    await fs.writeFile(path.join(folder.path, file), text);
  }
  shareCopies(folder.path);

  const root = pathToFileURL(`${folder.path}/`);
  const capabilities = Capabilities.create<FsCapability>({ fs: { ...fs, existsSync, statSync, readFileSync } });
  const shared = await sharedFiles(capabilities, root);
  const read = Object.fromEntries(
    Object.keys(FILES).map((file) => [file, readFileSync(packageFile(shared, file, root), "utf8")]),
  );
  expect(read).toEqual(FILES);
  const left = (await fs.readdir(folder.path, { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile() && entry.name !== "shared.json")
    .map((entry) => readFileSync(path.join(entry.parentPath, entry.name), "utf8"));
  expect(left.toSorted()).toEqual([...new Set(Object.values(FILES))].toSorted());
});

test("a checkout has no list, and each file is in its place", async () => {
  await using folder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-share-"));
  const root = pathToFileURL(`${folder.path}/`);
  const capabilities = Capabilities.create<FsCapability>({ fs: { ...fs, existsSync, statSync, readFileSync } });
  const shared = await sharedFiles(capabilities, root);
  expect(packageFile(shared, "web/app/assets/run-B2.js", root).href).toBe(`${root.href}web/app/assets/run-B2.js`);
});
