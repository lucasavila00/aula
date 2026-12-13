// The root a folder belongs to, as its `aula.json` declares (#1427): the lookup walks from
// the folder given up its parents — never to a parent `index.ts` — and stops at the first
// folder with an `aula.json` (the nearest file wins), after checking that folder for one, at
// the first folder with a `.git` (a file or a folder), or at the filesystem root. An
// `aula.json` has one field, `root`, the root folder relative to the file; the caller refuses
// a folder that is not that root, so a command pointed at a video folder cannot silently run
// without the root's settings. With no `aula.json` found, there is no declared root and the
// folder given stands.

import path from "node:path";

import type { Capabilities } from "@beff/diy";

import type { FsCapability } from "@beff/aula-narration/node";

import { error, Problems } from "./diagnostics.ts";
import { Parsers } from "./parsers.ts";
import { attempt } from "./pool.ts";

/** The `aula.json` that governs a folder: the file, the folder that holds it, and the root
 * folder it declares (absolute). */
export interface DeclaredRoot {
  /** The folder that holds `aula.json` (absolute). */
  folder: string;
  /** The `aula.json` file (absolute). */
  file: string;
  /** The root folder it declares (absolute): the `root` field, resolved from its folder. */
  root: string;
}

/** The `bad-aula-json` error of an `aula.json` that is not `{"root": "<folder>"}`. */
function badAULAJson(shown: string, reason: string): Problems {
  return new Problems([
    error(`${shown}: ${reason}`, {
      code: "bad-aula-json",
      location: { file: shown, line: 1, col: 0 },
      hint: `aula.json has one field: {"root": "<folder relative to this file>"}`,
    }),
  ]);
}

/** The declared root of the `aula.json` at `file` in `folder`, named from `root` (the working
 * directory). Throws `bad-aula-json` when the file is not one field, `root`, a string. */
async function declared(
  capabilities: Capabilities<FsCapability>,
  root: string,
  folder: string,
  file: string,
): Promise<DeclaredRoot> {
  const shown = path.relative(root, file) || file;
  const read = await attempt(Promise.resolve().then(() => capabilities.fs.readFileSync(file, "utf8")));
  if (read._tag === "Left") throw badAULAJson(shown, "cannot be read");
  const json = await attempt(Promise.resolve().then(() => JSON.parse(read.right) as unknown));
  if (json._tag === "Left") throw badAULAJson(shown, "invalid JSON");
  const value = json.right;
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw badAULAJson(shown, `expected {"root": "<folder>"}`);
  }
  const extra = Object.keys(value).find((key) => key !== "root");
  if (extra !== undefined) throw badAULAJson(shown, `unexpected field "${extra}"`);
  const parsed = Parsers.AulaJson.safeParse(value);
  if (!parsed.success) {
    throw badAULAJson(shown, Reflect.get(value, "root") === undefined ? `missing "root"` : `"root" must be a string`);
  }
  return { folder, file, root: path.resolve(folder, parsed.data.root) };
}

/** The root that an `aula.json` declares for `folder` (absolute), or null when the lookup finds
 * none: from `folder` up, the first `aula.json` wins (checked before the `.git` stop of the
 * same folder), and the walk stops after the first folder with a `.git` or at the filesystem
 * root. `root` is the working directory: the paths of its errors are named from it. Throws
 * `bad-aula-json` for a malformed file. */
export async function declaredRoot(
  capabilities: Capabilities<FsCapability>,
  root: string,
  folder: string,
): Promise<DeclaredRoot | null> {
  for (let dir = path.resolve(folder); ;) {
    const file = path.join(dir, "aula.json");
    if (capabilities.fs.existsSync(file)) return await declared(capabilities, root, dir, file);
    if (capabilities.fs.existsSync(path.join(dir, ".git"))) return null;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}
