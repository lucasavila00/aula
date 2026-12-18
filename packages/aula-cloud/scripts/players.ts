// `pnpm version-packages` runs it after `changeset version`: adds the new version of this package
// to players.json, the list of the released players that `aula-cloud init` installs. The release
// of that version publishes @beff/aula-player at it too (one fixed version group).
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const PACKAGE = fileURLToPath(new URL("..", import.meta.url));
const version: unknown = Reflect.get(
  Object(JSON.parse(readFileSync(join(PACKAGE, "package.json"), "utf8"))),
  "version",
);
const players: unknown = JSON.parse(readFileSync(join(PACKAGE, "players.json"), "utf8"));
if (typeof version !== "string" || !Array.isArray(players))
  throw new Error("aula-cloud has no version or no players.json");
const versions = [...new Set([...players.map(String), version])].toSorted((a, b) =>
  a.localeCompare(b, "en", { numeric: true }),
);
writeFileSync(join(PACKAGE, "players.json"), JSON.stringify(versions) + "\n");
