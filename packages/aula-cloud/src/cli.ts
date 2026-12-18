#!/usr/bin/env node
// The `aula-cloud` command: `aula-cloud init <folder>` writes the project of aula-cloud
// (src/init.ts) with a player of each released version (players.json, which each release
// updates) and of the version of this package.
import { randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import process from "node:process";

import { init, nextSteps } from "./init.ts";

const [command, folder, ...rest] = process.argv.slice(2);
if (command !== "init" || folder == null || rest.length > 0) {
  console.error("usage: aula-cloud init <folder>");
  process.exit(2);
}

const read = async (file: string): Promise<unknown> =>
  JSON.parse(await readFile(new URL(file, import.meta.url), "utf8"));
const released = await read("../players.json");
const version = Reflect.get(Object(await read("../package.json")), "version");
if (!Array.isArray(released) || typeof version !== "string") throw new Error("aula-cloud has no list of players");
const versions = await init(
  { mkdir, writeFile },
  folder,
  [...released.map(String), version],
  randomBytes(32).toString("hex"),
);
console.log(`${folder}: an aula-cloud project with the players ${versions.join(", ")}.
Test it locally, then deploy it:

cd ${folder}
${nextSteps()}`);
