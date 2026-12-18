// `pnpm build`, after `tsc` compiles src/ into dist/: writes the manifest of the published package
// (package.publish.json, which `prepack` puts in place of package.json). Its dependencies are
// the players of aula: each published version of @beff/aula-player and the version of this
// package, each as `aula-player-<version>`: `npm:@beff/aula-player@<version>`. `npm view` gives
// the published versions; before the first publish, npm has none.
import { spawnSync } from "node:child_process";
import { chmodSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const PACKAGE = fileURLToPath(new URL("..", import.meta.url));

const json: unknown = JSON.parse(readFileSync(join(PACKAGE, "package.json"), "utf8"));
if (typeof json !== "object" || json == null) throw new Error("package.json is not an object");
const field = (key: string): unknown => Reflect.get(json, key);
const version = field("version");
if (typeof version !== "string") throw new Error("package.json has no version");

/** The published versions of @beff/aula-player: none when npm does not have the package. */
function published(): string[] {
  const view = spawnSync("npm", ["view", "@beff/aula-player", "versions", "--json"], { encoding: "utf8" });
  if (view.status !== 0) {
    if (view.stdout.includes("E404") || view.stderr.includes("E404")) return [];
    throw new Error(`npm view @beff/aula-player versions: ${view.stderr}`);
  }
  const versions: unknown = JSON.parse(view.stdout);
  if (typeof versions === "string") return [versions];
  if (!Array.isArray(versions) || !versions.every((one) => typeof one === "string")) {
    throw new Error(`npm view @beff/aula-player versions: not a list of versions: ${view.stdout}`);
  }
  return versions;
}

const versions = [...new Set([...published(), version])];
const players = Object.fromEntries(versions.map((one) => [`aula-player-${one}`, `npm:@beff/aula-player@${one}`]));
writeFileSync(
  join(PACKAGE, "package.publish.json"),
  JSON.stringify(
    {
      name: field("name"),
      version,
      type: field("type"),
      description: field("description"),
      license: field("license"),
      keywords: field("keywords"),
      repository: field("repository"),
      bin: { "aula-cloud": "dist/cli.js" },
      files: field("files"),
      engines: field("engines"),
      dependencies: players,
      publishConfig: { access: "public" },
    },
    null,
    2,
  ) + "\n",
);
chmodSync(join(PACKAGE, "dist/cli.js"), 0o755);
