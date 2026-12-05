// Resolves the CLI's @beff/aula and the one a project folder resolves, and stops when they differ
// (`requireMatchingAulaVersion`). Node's resolution from the folder is the project's installed
// copy; the CLI's is the one next to this package (the version it was built with).

import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

import type { Capabilities } from "@beff/diy";
import { Parsers } from "@beff/aula-bundle";
import { requireMatchingAulaVersion, wrongArgument } from "@beff/aula-project";

import type { FsCapability } from "./capabilities.ts";

const AULA = "@beff/aula";

/** The version string in the package.json of `AULA` that Node resolves from `fromFile`. */
function aulaVersionAt(capabilities: Capabilities<FsCapability>, fromFile: string): string {
  const require = createRequire(fromFile);
  let entry: string;
  try {
    entry = require.resolve(AULA);
  } catch {
    throw wrongArgument(
      `could not resolve ${AULA} from ${path.dirname(fromFile)}`,
      "install @beff/aula in the project (same version as @beff/aula-cli)",
    );
  }
  let dir = path.dirname(entry);
  for (;;) {
    const file = path.join(dir, "package.json");
    if (capabilities.fs.existsSync(file)) {
      const parsed = Parsers.PackageJson.safeParse(JSON.parse(capabilities.fs.readFileSync(file, "utf8")));
      if (parsed.success && parsed.data.name === AULA) {
        const version = parsed.data.version;
        if (typeof version === "string" && version !== "") return version;
        throw wrongArgument(
          `${file} has no version`,
          "align the versions: install the same version of @beff/aula and @beff/aula-cli",
        );
      }
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  throw wrongArgument(
    `could not find ${AULA}'s package.json from ${entry}`,
    "align the versions: install the same version of @beff/aula and @beff/aula-cli",
  );
}

/** The @beff/aula version this CLI resolves (the one it was built with). */
export function cliAulaVersion(capabilities: Capabilities<FsCapability>): string {
  return aulaVersionAt(capabilities, fileURLToPath(import.meta.url));
}

/** The @beff/aula version Node resolves from `folder` (the project's installed copy). */
export function projectAulaVersion(capabilities: Capabilities<FsCapability>, folder: string): string {
  return aulaVersionAt(capabilities, path.join(folder, "index.ts"));
}

/** Stops when the project's @beff/aula is not the CLI's. */
export function assertAulaVersion(capabilities: Capabilities<FsCapability>, folder: string): void {
  requireMatchingAulaVersion(cliAulaVersion(capabilities), projectAulaVersion(capabilities, folder));
}
