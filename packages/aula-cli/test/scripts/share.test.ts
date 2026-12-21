// The package ships each file one time (share.ts), and the CLI reads every file of the web
// build from the copy that stays (`packageFile`).
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { Capabilities } from "@beff/diy";
import { type AssetsCapability, type RunStorageCapability } from "aula-engine";
import { videoRun } from "@beff/aula";
import { nodeEngine } from "@beff/aula/node";
import { expect, test } from "vitest";

import type { FsCapability } from "aula-voice/node";
import { packageFile, sharedFiles } from "../../src/package.ts";
import { shareCopies } from "../../scripts/share.ts";

/** The engine bag of a test: `sharedFiles` and `packageFile` read the dependency package path. */
const tested = await nodeEngine();
const capabilities = Capabilities.create<AssetsCapability | FsCapability | RunStorageCapability>({
  ...tested,
  fs: { ...fs, existsSync, readFileSync, statSync },
});

const FILES: Record<string, string> = {
  "licenses/espeak-ng-COPYING.txt": "the notice",
  "licenses/misaki-LICENSE.txt": "the Apache license",
  "src/cli.js": "the CLI",
  "src/generated/aula.core.wasm": "the engine",
  "src/generated/tagger.bin": "the tagger",
  "web/site/index.html": "the site page",
  "web/site/aula-npm/assets/aula.core-Bt1.wasm": "the engine",
  "web/site/aula-npm/assets/tagger-Ed1.bin": "the tagger",
  "web/site/aula-npm/assets/run-Cx.js": "the site's run",
  "web/site/aula-npm/assets/voice_bg-Dk.wasm": "the voice",
  "web/site/aula-npm/third-party-licenses/espeak-ng-COPYING.txt": "the notice",
  "web/site/aula-npm/third-party-licenses/misaki-LICENSE.txt": "the Apache license",
};

/** The files of a dependency, by its name and the path of each in its folder. */
const DEPENDENCY_FILES: Record<string, string> = {
  "voice/wasm/voice_bg.wasm": "the voice",
  "voice/LICENSE-APACHE": "the Apache license",
};

test("each file of the web build reads the same bytes after the package keeps one copy of each", async () => {
  await using folder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-share-"));
  await using dependency = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-share-dependency-"));
  for (const [file, text] of Object.entries(FILES)) {
    await fs.mkdir(path.dirname(path.join(folder.path, file)), { recursive: true });
    await fs.writeFile(path.join(folder.path, file), text);
  }
  const dependencies: Record<string, string> = {};
  for (const [file, text] of Object.entries(DEPENDENCY_FILES)) {
    dependencies[file] = path.join(dependency.path, file);
    await fs.mkdir(path.dirname(dependencies[file]), { recursive: true });
    await fs.writeFile(dependencies[file], text);
  }
  shareCopies(folder.path, dependencies);

  await using _run = await videoRun(tested);
  const root = pathToFileURL(`${folder.path}/`);
  const shared = await sharedFiles(capabilities, root);
  expect(shared["web/site/aula-npm/assets/voice_bg-Dk.wasm"]).toBe("node_modules/voice/wasm/voice_bg.wasm");
  // A license text belongs to its component: the same bytes in a dependency is a coincidence.
  expect(shared["web/site/aula-npm/third-party-licenses/misaki-LICENSE.txt"]).toBe("licenses/misaki-LICENSE.txt");
  const resolve = (specifier: string): URL => pathToFileURL(path.join(dependency.path, specifier));
  const read = Object.fromEntries(
    Object.keys(FILES).map((file) => [
      file,
      readFileSync(packageFile(capabilities, shared, file, root, resolve), "utf8"),
    ]),
  );
  expect(read).toEqual(FILES);
  const left = (await fs.readdir(folder.path, { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile() && entry.name !== "shared.json")
    .map((entry) => readFileSync(path.join(entry.parentPath, entry.name), "utf8"));
  const shipped = new Set(Object.values(FILES));
  shipped.delete("the voice");
  expect(left.toSorted()).toEqual([...shipped].toSorted());
});

test("a checkout has no list, and each file is in its place", async () => {
  await using folder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-share-"));
  await using _run = await videoRun(tested);
  const root = pathToFileURL(`${folder.path}/`);
  const shared = await sharedFiles(capabilities, root);
  expect(
    packageFile(capabilities, shared, "web/site/aula-npm/assets/run-Cx.js", root, (specifier) => new URL(specifier))
      .href,
  ).toBe(`${root.href}web/site/aula-npm/assets/run-Cx.js`);
});
