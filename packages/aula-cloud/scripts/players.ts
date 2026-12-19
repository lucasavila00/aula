// `pnpm version-packages` runs it before `changeset version`: adds the player of the version that
// is about to be released (`aula-player-<version>`, `npm:@beff/aula-player@<version>`) to the
// dependencies of package.json. The published package depends on each released player, and on the
// player of its own version (scripts/build.ts), so an install of any version has every player.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const FILE = join(fileURLToPath(new URL("..", import.meta.url)), "package.json");
const json: unknown = JSON.parse(readFileSync(FILE, "utf8"));
const version: unknown = Reflect.get(Object(json), "version");
const dependencies: unknown = Reflect.get(Object(json), "dependencies");
if (typeof version !== "string" || typeof dependencies !== "object" || dependencies == null) {
  throw new Error("package.json of aula-cloud has no version or no dependencies");
}
Reflect.set(dependencies, `aula-player-${version}`, `npm:@beff/aula-player@${version}`);
writeFileSync(FILE, JSON.stringify(json, null, 2) + "\n");
