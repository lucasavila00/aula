// The file operations of the commands.

import type { existsSync } from "node:fs";
import type * as fsPromises from "node:fs/promises";

import type { Capability } from "@beff/diy";

/** A subset of `node:fs/promises`, and `existsSync`, which never throws. */
type FsLike = Pick<
  typeof fsPromises,
  "readFile" | "writeFile" | "rename" | "rm" | "mkdir" | "mkdtemp" | "readdir" | "stat"
> & { existsSync: typeof existsSync };
export type FsCapability = Capability<"fs", FsLike>;
