// The folder of the package's files: the package folder in a checkout (this file is in src/), and
// dist/ in the npm package (the bundle is in dist/src/, and dist/ has copies of the files).

import { printErrors } from "@beff/client";
import type { Capabilities } from "@beff/diy";

import { parseJson } from "aula-engine";
import type { FsCapability } from "aula-voice/node";
import { Parsers } from "./parsers.ts";

/** The package folder in a checkout; `dist/` in the npm package. */
export const PACKAGE = new URL("../", import.meta.url);

/** The list of the files that the npm package ships one time (scripts/share.ts): the path of each
 * file of web/ that is not in the package, to the path of the file with the same bytes. Both are
 * paths from the package folder, or `DEPENDENCY`, the name of a dependency and the path of a file
 * in its folder. A checkout has no list: each file is in its place. */
export const SHARED = "web/shared.json";

/** The start of a path of `SHARED` that is a file of a dependency: the rest is the name of the
 * dependency and the path of the file in its folder. */
export const DEPENDENCY = "node_modules/";

/** The list of `SHARED` under `root`: empty when there is no list. A list that is there but
 * does not parse throws naming it. */
export async function sharedFiles(
  capabilities: Capabilities<FsCapability>,
  root: URL,
): Promise<Readonly<Record<string, string>>> {
  const list = new URL(SHARED, root);
  if (!capabilities.fs.existsSync(list)) return {};
  const json = parseJson(await capabilities.fs.readFile(list, "utf8"));
  if (json._tag === "Left") throw json.left;
  const parsed = Parsers.SharedFiles.safeParse(json.right);
  if (!parsed.success) throw new Error(`${SHARED}: ${printErrors(parsed.errors)}`);
  return parsed.data;
}

/** The URL to read the package file `file` (a path from `root`) from: the file, or the file with
 * the same bytes when the package ships it one time. `resolve` gives the URL of a specifier: a file
 * of a dependency is found next to the dependency's `package.json`. */
export function packageFile(
  shared: Readonly<Record<string, string>>,
  file: string,
  root: URL,
  resolve: (specifier: string) => URL,
): URL {
  const kept = shared[file] ?? file;
  if (!kept.startsWith(DEPENDENCY)) return new URL(kept, root);
  const parts = kept.slice(DEPENDENCY.length).split("/");
  const name = parts.slice(0, parts[0]?.startsWith("@") === true ? 2 : 1);
  return new URL(parts.slice(name.length).join("/"), resolve(`${name.join("/")}/package.json`));
}

/** The version of `@beff/aula-cli`: in the npm package, its package.json is next to `dist/`; in a
 * checkout, it is the package.json of packages/aula-cli (this package is @beff/aula-cli). A
 * package.json that gives no string version throws naming it. */
export async function cliVersion(capabilities: Capabilities<FsCapability>, root: URL): Promise<string> {
  const published = new URL("../package.json", root);
  const file = capabilities.fs.existsSync(published) ? published : new URL("../aula-cli/package.json", root);
  const json = parseJson(await capabilities.fs.readFile(file, "utf8"));
  if (json._tag === "Left") throw json.left;
  const parsed = Parsers.CliPackageJson.safeParse(json.right);
  if (!parsed.success) throw new Error(`${file.pathname}: ${printErrors(parsed.errors)}`);
  return parsed.data.version;
}
