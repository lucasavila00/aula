// Writes the npm package into packages/aula-cli/dist/ (`pnpm build`, run before packing):
// - `dist/proxy.js`: the `aula` command (src/proxy.ts), which runs the native program;
// - `dist/web/site/`: the player, which aula-cloud reads from npm, with its licenses. A page of aula-cloud is
//   prebuilt, so the package has no file that makes speech in the browser.
// The published manifest (package.publish.json, which `prepack` puts in place of package.json) has no
// dependency. `aulaProgram` says that the package needs the program, and of which commit. `aulaPlayer`
// lists the files of the player.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

import * as esbuild from "esbuild-wasm";

import { type AulaPlayer, type AulaProgram, PLAYER_FOLDER } from "aula-engine/contract";

import type { PlayerFiles } from "../src/parsers.ts";

const PACKAGE = fileURLToPath(new URL("..", import.meta.url));
const DIST = join(PACKAGE, "dist");

rmSync(DIST, { recursive: true, force: true });
mkdirSync(DIST);
const proxy = await esbuild.transform(readFileSync(join(PACKAGE, "src/proxy.ts"), "utf8"), {
  loader: "ts",
  target: "node26",
});
await esbuild.stop();
writeFileSync(join(DIST, "proxy.js"), proxy.code, { mode: 0o755 });

// The page of `aula build` (packages/aula-player's build, made by `pnpm build`),
// without the files that only a dynamic page loads (`dynamic`) and without the manifest of the build
// (`.vite/`), which only its tests read.
const SITE = join(DIST, "web/site");
const PLAYER = join(PACKAGE, "web/site");
const page: PlayerFiles = JSON.parse(readFileSync(join(PLAYER, ".player.json"), "utf8"));
cpSync(PLAYER, SITE, {
  recursive: true,
  filter: (from) => {
    const file = relative(PLAYER, from).split(sep).join("/");
    return file !== ".vite" && !page.dynamic.includes(file);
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
const aulaProgram: AulaProgram = {
  commit: execFileSync("git", ["rev-parse", "HEAD"], { cwd: PACKAGE, encoding: "utf8" }).trim(),
};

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
  engines: field("engines"),
  publishConfig: { access: "public" },
  aulaProgram,
  aulaPlayer,
};
writeFileSync(join(PACKAGE, "package.publish.json"), JSON.stringify(published, null, 2) + "\n");
