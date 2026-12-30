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
const OWN = [
  import.meta.resolve("@beff/aula"),
  import.meta.resolve("aula-engine"),
  import.meta.resolve("aula-project"),
].map((entry) => `${path.dirname(fileURLToPath(entry))}${path.sep}`);

/** The host of the files of the workspace. */
export const diskHost = (capabilities: Capabilities<RunStorageCapability>): Host => ({
  frames: (made) => stackFrames(capabilities, made),
  name: (file) => {
    const full = path.resolve(file.startsWith("file:") ? fileURLToPath(file) : file);
    const at = path.relative(ROOT, full);
    return file === "" || at.startsWith("..") || OWN.some((folder) => full.startsWith(folder)) ? null : at;
  },
  exists: (file) => fs.existsSync(path.resolve(ROOT, file)),
  media: (file) => {
    const stat = fs.statSync(file, { throwIfNoEntry: false });
    return stat?.isFile() === true ? { size: stat.size, read: () => fs.readFileSync(file) } : null;
  },
  clips: diskClips,
});
