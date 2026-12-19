#!/usr/bin/env node
// The `aula-cloud` command: `aula-cloud init <folder> --language <tag>` writes the project of aula-cloud
// (src/init.ts) with a player of each released version (players.json, which each release
// updates) and of the version of this package. It takes the files from template/ and dist/ of this
// package: `../template/` and `../dist/` hold both from src/cli.ts and from dist/cli.js.
import { randomBytes } from "node:crypto";
import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import process from "node:process";
import { fileURLToPath } from "node:url";

import { init, nextSteps } from "./init.ts";

const [command, folder, flag, language, ...rest] = process.argv.slice(2);
if (command !== "init" || folder == null || flag !== "--language" || language == null || rest.length > 0) {
  console.error(
    "usage: aula-cloud init <folder> --language <en|pt-BR|es>\n  --language: the language of the roots that the app builds",
  );
  process.exit(2);
}

const read = async (file: string): Promise<unknown> =>
  JSON.parse(await readFile(new URL(file, import.meta.url), "utf8"));
const released = await read("../players.json");
const version = Reflect.get(Object(await read("../package.json")), "version");
if (!Array.isArray(released) || typeof version !== "string") throw new Error("aula-cloud has no list of players");
const here = (path: string): string => fileURLToPath(new URL(path, import.meta.url));
const versions = await init(
  { readFile, mkdir, writeFile, cp },
  {
    template: here("../template/"),
    worker: here("../dist/worker.js"),
    licenses: here("../dist/licenses/"),
    app: here("../dist/app/"),
  },
  folder,
  [...released.map(String), version],
  language,
  randomBytes(32).toString("hex"),
);
console.log(`${folder}: an aula-cloud project with the players ${versions.join(", ")}.
Test it locally, then deploy it:

cd ${folder}
${nextSteps()}`);
