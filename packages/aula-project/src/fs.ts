// The file operations of the commands.

import type { existsSync, readFileSync, statSync } from "node:fs";
import type * as fsPromises from "node:fs/promises";

import type { Capability } from "@beff/diy";

/** A subset of `node:fs/promises`, and `existsSync`, which
 * never throws, with `statSync` and `readFileSync` (the header of a clip, which a check reads
 * in one synchronous call) and `realpathSync` (the check of the types). */
type FsLike = Pick<
  typeof fsPromises,
  "readFile" | "writeFile" | "rename" | "rm" | "mkdir" | "mkdtemp" | "readdir" | "stat" | "realpath"
> & {
  existsSync: typeof existsSync;
  statSync: typeof statSync;
  readFileSync: typeof readFileSync;
  realpathSync: (file: string) => string;
};
export type FsCapability = Capability<"fs", FsLike>;
