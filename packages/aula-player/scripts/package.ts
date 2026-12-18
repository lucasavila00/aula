// `pnpm build`, after `vite build` writes the page into packages/aula-cli/web/site/: makes the
// published package @beff/aula-player in dist/ (`publishConfig.directory` of package.json). Its
// files are the whole build of the page (`index.html` with its slots unfilled, `aula-player.json`,
// `assets/`, the license texts) with the manifest of the package, this README, the changelog and
// the repository's LICENSE. The manifest has no dependency and no script: a host copies the
// files and fills `index.html` with `player-page` of the engine.
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const PACKAGE = fileURLToPath(new URL("..", import.meta.url));
const PAGE = join(PACKAGE, "../aula-cli/web/site");
const OUT = join(PACKAGE, "dist");

const json: unknown = JSON.parse(readFileSync(join(PACKAGE, "package.json"), "utf8"));
if (typeof json !== "object" || json == null) throw new Error("package.json is not an object");
const field = (key: string): unknown => Reflect.get(json, key);

rmSync(OUT, { recursive: true, force: true });
cpSync(PAGE, OUT, { recursive: true });
const published = {
  name: field("name"),
  version: field("version"),
  description: field("description"),
  license: field("license"),
  keywords: field("keywords"),
  repository: field("repository"),
};
writeFileSync(join(OUT, "package.json"), JSON.stringify(published, null, 2) + "\n");
cpSync(join(PACKAGE, "README.md"), join(OUT, "README.md"));
cpSync(join(PACKAGE, "../../LICENSE"), join(OUT, "LICENSE"));
if (existsSync(join(PACKAGE, "CHANGELOG.md"))) cpSync(join(PACKAGE, "CHANGELOG.md"), join(OUT, "CHANGELOG.md"));
