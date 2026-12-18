#!/usr/bin/env node
// The `aula-cloud` command: `aula-cloud init <folder>` writes the Wrangler project of aula-cloud
// (src/init.ts) with each player that this package depends on: the dependencies
// `aula-player-<version>` (`npm:@beff/aula-player@<version>`) of its package.json.
import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname } from "node:path";
import process from "node:process";

import { init, PLAYER_MANIFEST } from "./init.ts";

const [command, folder, ...rest] = process.argv.slice(2);
if (command !== "init" || folder == null || rest.length > 0) {
  console.error("usage: aula-cloud init <folder>");
  process.exit(2);
}

const require = createRequire(import.meta.url);
const manifest: unknown = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
const dependencies: unknown =
  typeof manifest === "object" && manifest != null ? Reflect.get(manifest, "dependencies") : null;
const names = Object.keys(typeof dependencies === "object" && dependencies != null ? dependencies : {}).filter((name) =>
  name.startsWith("aula-player-"),
);
const players = names.map((name) => dirname(require.resolve(`${name}/${PLAYER_MANIFEST}`)));
const versions = await init({ cp, mkdir, readFile, writeFile }, folder, players);
console.log(
  `${folder}: a Wrangler project with the players ${versions.join(", ")}. Deploy it with \`npx wrangler deploy\`.`,
);
