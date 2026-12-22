// The folder of the files of aula: `dist/` in the program (its JavaScript is in `dist/src/`,
// scripts/build-bare.ts), and the package folder when a test runs the sources.

import { printErrors } from "@beff/client";
import type { Capabilities } from "@beff/diy";

import { parseJson } from "aula-engine";
import type { FsCapability } from "aula-voice/node";
import { Parsers } from "./parsers.ts";

/** `dist/` in the program; the package folder in a checkout. */
export const PACKAGE = new URL("../", import.meta.url);

/** The version of aula: in the program, the package.json is next to `dist/`; in a checkout, it is the
 * package.json of packages/aula-cli. A package.json that gives no string version throws naming it. */
export async function cliVersion(capabilities: Capabilities<FsCapability>, root: URL): Promise<string> {
  const published = new URL("../package.json", root);
  const file = capabilities.fs.existsSync(published) ? published : new URL("../aula-cli/package.json", root);
  const json = parseJson(await capabilities.fs.readFile(file, "utf8"));
  if (json._tag === "Left") throw json.left;
  const parsed = Parsers.CliPackageJson.safeParse(json.right);
  if (!parsed.success) throw new Error(`${file.pathname}: ${printErrors(parsed.errors)}`);
  return parsed.data.version;
}
