// The three aula packages (`@beff/aula`, `@beff/aula-cli` and `@beff/aula-method`) have one
// version (#1651). Each command checks it first, with no network: a difference is the error
// `version-mismatch`, and the command does not run.

import path from "node:path";

import type { Capabilities } from "@beff/diy";
import { type AssetsCapability, getEngineMemoized, parseJson, Problems, type RunStorageCapability } from "aula-engine";
import type { FsCapability } from "aula-voice/program";

import { Parsers } from "./parsers.ts";

/** The packages that must have the version of the CLI. */
const PACKAGES = ["@beff/aula", "@beff/aula-method"] as const;

/** The first `node_modules/@beff` folder from `repository` upwards, or nothing. */
function beffFolder(capabilities: Capabilities<FsCapability>, repository: string): string | undefined | null {
  for (let dir = path.resolve(repository); ;) {
    const folder = path.join(dir, "node_modules", "@beff");
    if (capabilities.fs.existsSync(folder)) return folder;
    const parent = path.dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
}

/** The file in the install of `repository` that keeps the latest version of aula on npm (update.ts):
 * `.cache/aula/update.json` of the first `node_modules` from `repository` upwards that has aula. Nothing
 * when there is no install: `@beff/aula` of a source checkout of aula is a link out of `node_modules`. */
export async function latestFile(
  capabilities: Capabilities<FsCapability>,
  repository: string,
): Promise<string | undefined | null> {
  const folder = beffFolder(capabilities, repository);
  if (folder == null) return undefined;
  const aula = path.join(folder, "aula");
  if (!capabilities.fs.existsSync(aula)) return undefined;
  const installed = (await capabilities.fs.realpath(aula)).split(path.sep).includes("node_modules");
  return installed ? path.join(path.dirname(folder), ".cache", "aula", "update.json") : undefined;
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
  const json = parseJson(await capabilities.fs.readFile(file, "utf8"));
  if (json._tag === "Left") throw json.left;
  const parsed = Parsers.PackageJson.safeParse(json.right);
  return parsed.success ? parsed.data.version : undefined;
}

/** Throws `version-mismatch` when `@beff/aula` or `@beff/aula-method`, in the first
 * `node_modules/@beff` folder from `repository` upwards, has another version than `cli` (the version of
 * the running `@beff/aula-cli`), compared as text. A package that is not found is not compared. */
export async function oneVersion(
  capabilities: Capabilities<AssetsCapability | FsCapability | RunStorageCapability>,
  repository: string,
  cli: string,
): Promise<void> {
  const folder = beffFolder(capabilities, repository);
  if (folder == null) return;
  const [aula, method] = await Promise.all(PACKAGES.map((name) => installedVersion(capabilities, folder, name)));
  const engine = await getEngineMemoized(capabilities);
  const mismatch = engine.engine.oneVersion(cli, aula, method);
  if (mismatch != null) throw new Problems([mismatch]);
}
