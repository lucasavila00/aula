// The package ships each file one time (share.ts), and the CLI reads every file of the web
// build from the copy that stays (`packageFile`).
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import type { FsCapability } from "aula-voice/node";
import { packageFile, sharedFiles } from "../../src/package.ts";
import { shareCopies } from "../../scripts/share.ts";

const FILES: Record<string, string> = {
  "licenses/espeak-ng-COPYING.txt": "the notice",
  "src/cli.js": "the CLI",
  "src/generated/aula.core.wasm": "the engine",
  "src/generated/tagger.bin": "the tagger",
  "web/site/index.html": "the site page",
  "web/site/assets/aula.core-Bt1.wasm": "the engine",
  "web/site/assets/tagger-Ed1.bin": "the tagger",
  "web/site/assets/run-Cx.js": "the site's run",
  "web/site/third-party-licenses/espeak-ng-COPYING.txt": "the notice",
};

test("each file of the web build reads the same bytes after the package keeps one copy of each", async () => {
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
  expect(packageFile(shared, "web/site/assets/run-Cx.js", root).href).toBe(`${root.href}web/site/assets/run-Cx.js`);
});
