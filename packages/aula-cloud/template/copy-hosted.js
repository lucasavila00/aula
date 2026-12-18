// Copies the hosted files of the language of the app (LANGUAGE of wrangler.jsonc) into R2, at
// hosted/<sha256>/<name>: for each installed player (node_modules/aula-player-*), the files that
// its aula-player.json lists for that language (the aula-voice weights, and the tagger of pt-BR
// and es). The builds read them there: their Container cannot reach aula's host. A file that R2
// has is skipped; a new one comes from aula's host, and its SHA-256 is checked.
// `npm run dev` runs it with --local (the R2 of `wrangler dev`), `npm run deploy` with --remote.
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";

import { unstable_readConfig } from "wrangler";

const where = process.argv[2];
if (where !== "--local" && where !== "--remote") throw new Error("usage: node copy-hosted.js --local|--remote");
const config = unstable_readConfig({ config: "wrangler.jsonc" });
const language = config.vars.LANGUAGE;
const bucket = config.r2_buckets.find((one) => one.binding === "BUNDLES")?.bucket_name;
if (typeof language !== "string" || bucket == null) {
  throw new Error(
    "wrangler.jsonc has no LANGUAGE or no R2 bucket BUNDLES: write the project again with aula-cloud init",
  );
}

/** Whether R2 has `key`: `wrangler r2 object get` gives its first bytes, or fails. */
function has(key) {
  return new Promise((resolve) => {
    const child = spawn("npx", ["wrangler", "r2", "object", "get", `${bucket}/${key}`, "--pipe", where], {
      stdio: ["ignore", "pipe", "ignore"],
    });
    child.stdout.once("data", () => {
      resolve(true);
      child.kill();
    });
    child.on("exit", () => resolve(false));
  });
}

const files = new Map();
for (const name of readdirSync("node_modules").filter((one) => one.startsWith("aula-player-"))) {
  const { aula, hosted } = JSON.parse(readFileSync(`node_modules/${name}/aula-player.json`, "utf8"));
  if (hosted == null) {
    throw new Error(
      `${name} (aula ${aula}) does not list its hosted files: remove its line from package.json, the builds of this app need a later player`,
    );
  }
  const own = hosted[language];
  if (own == null) {
    throw new Error(
      `LANGUAGE of wrangler.jsonc is ${language}: aula ${aula} narrates in ${Object.keys(hosted).join(", ")}`,
    );
  }
  for (const file of own) files.set(`hosted/${file.sha256}/${file.name}`, file);
}

const temp = mkdtempSync(join(tmpdir(), "aula-hosted-"));
for (const [key, { url, sha256 }] of files) {
  if (await has(key)) continue;
  const answer = await fetch(url);
  if (!answer.ok) throw new Error(`${url} gave ${answer.status}`);
  const bytes = new Uint8Array(await answer.arrayBuffer());
  if (createHash("sha256").update(bytes).digest("hex") !== sha256) throw new Error(`${url} does not have its SHA-256`);
  const file = join(temp, sha256);
  writeFileSync(file, bytes);
  const put = spawnSync("npx", ["wrangler", "r2", "object", "put", `${bucket}/${key}`, "--file", file, where], {
    stdio: "inherit",
  });
  if (put.status !== 0) throw new Error(`wrangler could not put ${key} in R2`);
  console.log(`copied ${key}`);
}
rmSync(temp, { recursive: true, force: true });
