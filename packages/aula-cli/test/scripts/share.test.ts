// The package ships each file one time (share.ts): the CLI reads every file of the web build from the
// copy that stays (`SHARED`), and the list of the player gives the same file of the package.
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import type { FsCapability } from "aula-voice/node";
import { sharedFiles } from "../../src/package.ts";
import { playerFiles, shareCopies } from "../../scripts/share.ts";

const capabilities = Capabilities.create<FsCapability>({ fs: { ...fs, existsSync, readFileSync, statSync } });

const FILES: Record<string, string> = {
  "licenses/espeak-ng-COPYING.txt": "the notice",
  "src/cli.js": "the CLI",
  "src/generated/aula.core.wasm": "the engine",
  "src/generated/tagger.bin": "the tagger",
  "web/site/index.html": "the site page",
  "web/site/aula-npm/assets/aula.core-Bt1.wasm": "the engine",
  "web/site/aula-npm/assets/tagger-Ed1.bin": "the tagger",
  "web/site/aula-npm/assets/run-Cx.js": "the site's run",
  "web/site/aula-npm/third-party-licenses/espeak-ng-COPYING.txt": "the notice",
};

test("each file of the web build and of the player reads the same bytes after the package keeps one copy of each", async () => {
  await using folder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-share-"));
  const root = path.join(folder.path, "dist");
  for (const [file, text] of Object.entries(FILES)) {
    await fs.mkdir(path.dirname(path.join(root, file)), { recursive: true });
    await fs.writeFile(path.join(root, file), text);
  }
  const player = playerFiles(root, shareCopies(root));

  const shared = await sharedFiles(capabilities, pathToFileURL(`${root}/`));
  const read = Object.keys(FILES).map((file) => [file, readFileSync(path.join(root, shared[file] ?? file), "utf8")]);
  expect(Object.fromEntries(read)).toEqual(FILES);
  const left = (await fs.readdir(root, { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile() && entry.name !== "shared.json")
    .map((entry) => readFileSync(path.join(entry.parentPath, entry.name), "utf8"));
  expect(left.toSorted()).toEqual([...new Set(Object.values(FILES))].toSorted());

  const played = Object.entries(player).map(([file, place]) => [
    `web/site/aula-npm/${file}`,
    readFileSync(path.join(folder.path, place.file), "utf8"),
  ]);
  expect(Object.fromEntries(played)).toEqual(
    Object.fromEntries(Object.entries(FILES).filter(([file]) => file.startsWith("web/site/aula-npm/"))),
  );
});
