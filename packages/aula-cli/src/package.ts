// `dist/`, the folder of the files of aula in the program: its JavaScript is in `dist/src/`
// (scripts/build-bare.ts).

import { printErrors } from "@beff/client";
import type { Capabilities } from "@beff/diy";

import { parseJson } from "aula-engine";
import type { FsCapability } from "aula-voice/program";
import { Parsers } from "./parsers.ts";

/** `dist/`. */
export const PACKAGE = new URL("../", import.meta.url);

/** The version of aula, from the package.json next to `dist/`. */
export async function cliVersion(capabilities: Capabilities<FsCapability>): Promise<string> {
  const file = new URL("../package.json", PACKAGE);
  const json = parseJson(await capabilities.fs.readFile(file, "utf8"));
  if (json._tag === "Left") throw json.left;
  const parsed = Parsers.CliPackageJson.safeParse(json.right);
  if (!parsed.success) throw new Error(`${file.pathname}: ${printErrors(parsed.errors)}`);
  return parsed.data.version;
}
