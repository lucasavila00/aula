// The three aula packages (`@beff/aula`, `@beff/aula-cli` and `@beff/aula-method`) have one
// version (#1651). Each command checks it first, with no network: a difference is the error
// `version-mismatch`, and the command does not run.

import path from "node:path";

import type { Capabilities } from "@beff/diy";
import { error, Problems } from "aula-engine";
import type { FsCapability } from "aula-voice/node";

import { Parsers } from "./parsers.ts";
import { newer } from "./version-order.ts";

/** The packages that must have the version of the CLI. */
const PACKAGES = ["@beff/aula", "@beff/aula-method"] as const;

/** The first `node_modules/@beff` folder from `root` upwards, or nothing. */
function beffFolder(capabilities: Capabilities<FsCapability>, root: string): string | undefined | null {
  for (let dir = path.resolve(root); ;) {
    const folder = path.join(dir, "node_modules", "@beff");
    if (capabilities.fs.existsSync(folder)) return folder;
    const parent = path.dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
}

/** The version of the installed package `name` in `folder` (a `node_modules/@beff` folder), or
 * nothing when it is not there or its package.json gives no version. */
async function installedVersion(
  capabilities: Capabilities<FsCapability>,
  folder: string,
  name: string,
): Promise<string | undefined | null> {
  const file = path.join(folder, name.slice("@beff/".length), "package.json");
  if (!capabilities.fs.existsSync(file)) return undefined;
  const parsed = Parsers.PackageJson.safeParse(JSON.parse(await capabilities.fs.readFile(file, "utf8")) as unknown);
  return parsed.success ? parsed.data.version : undefined;
}

/** Throws `version-mismatch` when `@beff/aula` or `@beff/aula-method`, in the first
 * `node_modules/@beff` folder from `root` upwards, has another version than `cli` (the version of
 * the running `@beff/aula-cli`), compared as text. A package that is not found is not compared. */
export async function oneVersion(capabilities: Capabilities<FsCapability>, root: string, cli: string): Promise<void> {
  const folder = beffFolder(capabilities, root);
  if (folder == null) return;
  const [aula, method] = await Promise.all(PACKAGES.map((name) => installedVersion(capabilities, folder, name)));
  if ((aula == null || aula === cli) && (method == null || method === cli)) return;
  const all = [aula ?? "not installed", cli, method ?? "not installed"];
  const highest = all.reduce((a, b) => (newer(b, a) ? b : a), cli);
  throw new Problems([
    error(
      `the aula packages have different versions: @beff/aula ${all[0]}, @beff/aula-cli ${cli}, @beff/aula-method ${all[2]}`,
      {
        code: "version-mismatch",
        hint: `install the three at one version, for example pnpm add @beff/aula@${highest} @beff/aula-cli@${highest} @beff/aula-method@${highest}`,
      },
    ),
  ]);
}
