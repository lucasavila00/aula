// Writes the npm package into packages/aula-cli/dist/ (`pnpm build`, run before packing):
// - `dist/proxy.js`: the `aula` command (src/proxy.ts), which starts the native program;
// - `dist/web/site/`: the player, which aula-cloud reads from npm, with its licenses. A page of aula-cloud is
//   prebuilt, so the package has no file that makes speech in the browser.
// The published manifest (package.publish.json, which `prepack` puts in place of package.json) has one
// optional dependency for each system: the package with its program, at the same version
// (packages/dev-scripts/pack-program.sh). npm installs only that of the computer. `aulaPlayer` lists the
// files of the player.
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

import { transform } from "rolldown/utils";

import { type AulaPlayer, PLAYER_FOLDER } from "aula-engine/contract";

const PACKAGE = fileURLToPath(new URL("..", import.meta.url));
const DIST = join(PACKAGE, "dist");

rmSync(DIST, { recursive: true, force: true });
mkdirSync(DIST);
const source = join(PACKAGE, "src/proxy.ts");
const proxy = await transform(source, readFileSync(source, "utf8"), { target: "node22" });
if (proxy.errors.length > 0) throw new Error(proxy.errors.map((one) => one.message).join("\n"));
writeFileSync(join(DIST, "proxy.js"), proxy.code, { mode: 0o755 });

// The page of `aula build` (packages/aula-player's build, made by `pnpm build`),
// without the files of the voice worker (`live`) and without the manifest of the build
// (`.vite/`), which only its tests read.
const SITE = join(DIST, "web/site");
const PLAYER = join(PACKAGE, "web/site");
/** The names of the files of the player that its build writes: the pages of the full and of the lite player, and the files
 * that only a page whose browser speaks loads. */
const page: { full: string; lite: string; live: string[] } = JSON.parse(
  readFileSync(join(PLAYER, ".player.json"), "utf8"),
);
cpSync(PLAYER, SITE, {
  recursive: true,
  filter: (from) => {
    const file = relative(PLAYER, from).split(sep).join("/");
    return file !== ".vite" && !page.live.includes(file);
  },
});

/** The files of the player: each path in `aula-npm/`, with its file in the package. */
function playerFiles(): AulaPlayer["files"] {
  const player = join(SITE, PLAYER_FOLDER);
  return Object.fromEntries(
    readdirSync(player, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name))
      .toSorted()
      .map((file) => [
        relative(player, file).split(sep).join("/"),
        {
          file: relative(PACKAGE, file).split(sep).join("/"),
          sha256: createHash("sha256").update(readFileSync(file)).digest("hex"),
        },
      ]),
  );
}
const aulaPlayer: AulaPlayer = { full: page.full, lite: page.lite, files: playerFiles() };

const manifest: unknown = JSON.parse(readFileSync(join(PACKAGE, "package.json"), "utf8"));
if (typeof manifest !== "object" || manifest == null) throw new Error("package.json is not an object");
const field = (key: string): unknown => Reflect.get(manifest, key);
const published = {
  name: field("name"),
  version: field("version"),
  type: field("type"),
  description: field("description"),
  license: field("license"),
  keywords: field("keywords"),
  repository: field("repository"),
  bin: { aula: "dist/proxy.js" },
  files: field("files"),
  // The releases of Node that have `process.execve`.
  engines: { node: "^22.15.0 || >=24" },
  publishConfig: { access: "public" },
  optionalDependencies: Object.fromEntries(
    ["linux-x64", "linux-arm64", "darwin-arm64"].map((system) => [`@beff/aula-cli-${system}`, field("version")]),
  ),
  aulaPlayer,
};
writeFileSync(join(PACKAGE, "package.publish.json"), JSON.stringify(published, null, 2) + "\n");
