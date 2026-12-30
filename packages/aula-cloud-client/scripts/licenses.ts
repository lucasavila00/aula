// The license files of dist/licenses/, for the web app (vite.config.ts) and for the card (build.ts).
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { inlinedPackages } from "bundle-tools/npm-licenses";

const LICENSES = fileURLToPath(new URL("../dist/licenses", import.meta.url));

/** Writes the license of each package that a bundle inlines (`inlinedPackages`). */
export function writeLicenses(base: string, inputs: readonly string[]): void {
  mkdirSync(LICENSES, { recursive: true });
  for (const { name, license } of inlinedPackages(base, inputs)) {
    writeFileSync(join(LICENSES, `${name.replace(/^@/, "").replace("/", "-")}-LICENSE.txt`), license);
  }
}
