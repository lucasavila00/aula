// The host of a fixture that Vitest imports: its modules and its files have their paths on the disk.

import * as fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import type { Capabilities } from "@beff/diy";
import { type Host, type RunStorageCapability, stackFrames } from "aula-engine";
import { diskClips } from "aula-engine/test";

/** The root of the workspace: the host names each file from it. */
const ROOT = path.resolve(fileURLToPath(new URL("../../..", import.meta.url)));

/** The folders of the code that has no name: aula itself. */
const OWN = ["packages/aula/", "packages/aula-engine/", "packages/aula-project/src/"];

/** The host of the files of the workspace. */
export const diskHost = (capabilities: Capabilities<RunStorageCapability>): Host => ({
  frames: (made) => stackFrames(capabilities, made),
  name: (file) => {
    const at = path.relative(ROOT, file.startsWith("file:") ? fileURLToPath(file) : file);
    return file === "" || at.startsWith("..") || OWN.some((folder) => at.startsWith(folder)) ? null : at;
  },
  exists: (file) => fs.existsSync(path.resolve(ROOT, file)),
  media: (file) => {
    const stat = fs.statSync(file, { throwIfNoEntry: false });
    return stat?.isFile() === true ? { size: stat.size, read: () => fs.readFileSync(file) } : null;
  },
  clips: diskClips,
});
