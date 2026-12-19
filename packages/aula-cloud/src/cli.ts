#!/usr/bin/env node
// The `aula-cloud` command.
//
// - `aula-cloud init <folder> --language <tag>` writes package.json, .env and .gitignore (init.ts).
// - `aula-cloud deploy` checks the settings (settings.ts), writes the Wrangler project into
//   .aula-cloud/, copies the hosted files of AULA_LANGUAGE into R2, applies the D1 migrations and
//   runs `wrangler deploy` with the settings as secrets. `--dry-run` writes .aula-cloud/ and prints
//   what `deploy` would do (plan.ts): it changes nothing on Cloudflare.
// - `aula-cloud dev` does the same steps on this machine, with `wrangler dev` and the local URLs.
// - `aula-cloud help` and `--help` print the commands, the settings of .env and where OPERATING.md
//   is. Each other argument prints the same text as an error.
//
// The project comes from this package: template/ (wrangler.jsonc, the Container), migrations/
// (the D1 migrations), dist/worker.js and dist/licenses/ (the Worker), dist/app/ (its web app, in
// public/app/), and each player that this
// package depends on (`aula-player-<version>`). `..` is the package from src/cli.ts and from
// dist/cli.js.
import { spawnSync, type SpawnSyncOptions } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { cp, mkdir, mkdtempDisposable, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";

import { init, nextSteps } from "./init.ts";
import { byVersion, count, header, lineDiff, planText, writtenBy } from "./plan.ts";
import { hasLocal, remoteKeys } from "./r2.ts";
import { DEPLOY, DEV, readSettings, type Setting, settingLines } from "./settings.ts";

const PACKAGE = fileURLToPath(new URL("..", import.meta.url));
const require = createRequire(import.meta.url);
/** The Wrangler project that each run writes, in the folder of the install. */
const OUT = ".aula-cloud";
const BUCKET = "aula-cloud-bundles";
const DATABASE = "aula-cloud";
/** `aula-cloud dev`: the app and the media origin on one port with two host names, and the
 * Keycloak of the README on this machine. */
const DEV_PORT = 8787;
const DEV_URLS = {
  APP_URL: `http://localhost:${String(DEV_PORT)}`,
  MEDIA_URL: `http://127.0.0.1:${String(DEV_PORT)}`,
  OIDC_ISSUER: "http://127.0.0.1:8080/realms/aula",
  OIDC_CLIENT_ID: "aula-cloud",
};
/** The settings that the Worker reads (env.ts of aula-cloud-worker). */
const WORKER_SETTINGS = [
  "APP_URL",
  "MEDIA_URL",
  "OIDC_ISSUER",
  "OIDC_CLIENT_ID",
  "AULA_LANGUAGE",
  "VISIBILITY",
  "UPLOAD_SECRET",
] as const;

/** The text of `aula-cloud help`: the commands, the settings of .env and the file for operators. */
const HELP = `aula-cloud installs, upgrades and runs the app aula-cloud of a company on Cloudflare.

Commands. Run deploy and dev in the folder of the install (the folder that init wrote):
  aula-cloud init <folder> --language <en|pt-BR|es>   write package.json, .env and .gitignore
  aula-cloud deploy [--dry-run]                       deploy to Cloudflare, or print what it would do
  aula-cloud dev                                      run the app on this machine
  aula-cloud help                                     print this text (--help too)

Settings. Each is a line of .env in the folder of the install, or a variable of the environment,
which wins. deploy needs each one; dev needs only AULA_LANGUAGE and UPLOAD_SECRET (VISIBILITY defaults to private):
${settingLines().join("\n")}

For the operator of an install, OPERATING.md has the first install, the OIDC issuer, the
Cloudflare account, what each command does, the checks of a deploy, the upgrade and the logs:
  ${join(PACKAGE, "OPERATING.md")}

An agent that makes videos needs no file: the MCP server of the app (<APP_URL>/mcp) says how to
use it.`;

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const own: unknown = JSON.parse(await readFile(join(PACKAGE, "package.json"), "utf8"));
const VERSION = String(Reflect.get(Object(own), "version"));

/** The settings `names`, from the environment or .env, or the error that names each one missing. */
async function settings<N extends Setting>(names: readonly N[]): Promise<(name: N) => string> {
  const dotenv = existsSync(".env") ? parseEnv(await readFile(".env", "utf8")) : {};
  const read = readSettings(names, dotenv, process.env);
  if ("error" in read) fail(read.error);
  return read.value;
}

/** A hosted file of a player (aula-player.json). */
interface Hosted {
  readonly url: string;
  readonly name: string;
  readonly sha256: string;
}

/** A player that this package depends on. */
interface Player {
  readonly version: string;
  readonly folder: string;
  /** The hosted files of each language, or null: aula 0.35.0 lists none. */
  readonly hosted: ReadonlyMap<string, readonly Hosted[]> | null | undefined;
}

/** The hosted files of each language of the aula-player.json of `name`. */
function hostedList(name: string, hosted: unknown): Map<string, Hosted[]> {
  const out = new Map<string, Hosted[]>();
  for (const [language, files] of Object.entries(Object(hosted))) {
    if (!Array.isArray(files)) fail(`the hosted files of ${language} of ${name} are not a list`);
    out.set(
      language,
      files.map((file: unknown) => {
        const [url, fileName, sha256]: unknown[] = ["url", "name", "sha256"].map((key) =>
          Reflect.get(Object(file), key),
        );
        if (typeof url !== "string" || typeof fileName !== "string" || typeof sha256 !== "string") {
          fail(`a hosted file of ${language} of ${name} has no url, name or sha256`);
        }
        return { url, name: fileName, sha256 };
      }),
    );
  }
  return out;
}

/** Each player that this package depends on (`aula-player-<version>`), by version. */
async function players(): Promise<Player[]> {
  const dependencies = Object.keys(Object(Reflect.get(Object(own), "dependencies")));
  const found: Player[] = [];
  for (const name of dependencies.filter((one) => one.startsWith("aula-player-"))) {
    const file = require.resolve(`${name}/aula-player.json`);
    const manifest: unknown = JSON.parse(await readFile(file, "utf8"));
    const format: unknown = Reflect.get(Object(manifest), "format");
    const version: unknown = Reflect.get(Object(manifest), "aula");
    if (format !== 1 || typeof version !== "string") {
      fail(`${name} has the format ${String(format)}: this aula-cloud reads players of the format 1`);
    }
    const hosted: unknown = Reflect.get(Object(manifest), "hosted");
    found.push({ version, folder: dirname(file), hosted: hosted == null ? null : hostedList(name, hosted) });
  }
  return found.toSorted((a, b) => byVersion(a.version, b.version));
}

/** The hosted files of `language` of `list`, by their key in R2. */
function hostedFiles(list: readonly Player[], language: string): Map<string, Hosted> {
  const files = new Map<string, Hosted>();
  for (const player of list) {
    if (player.hosted == null) continue;
    const ofLanguage = player.hosted.get(language);
    if (ofLanguage == null) {
      fail(`AULA_LANGUAGE is ${language}: aula ${player.version} narrates in ${[...player.hosted.keys()].join(", ")}`);
    }
    for (const file of ofLanguage) files.set(`hosted/${file.sha256}/${file.name}`, file);
  }
  return files;
}

/** The .aula-cloud/ of the last run: its version, its wrangler.jsonc, its players and its
 * migrations. */
async function lastRun() {
  const config = existsSync(join(OUT, "wrangler.jsonc")) ? await readFile(join(OUT, "wrangler.jsonc"), "utf8") : "";
  const list = async (folder: string) => (existsSync(join(OUT, folder)) ? await readdir(join(OUT, folder)) : []);
  return {
    version: writtenBy(config),
    wrangler: config,
    players: await list("public/players"),
    migrations: await list("migrations"),
  };
}

/** The D1 migrations of this package. npm packs no empty folder: a release with none has no
 * migrations/. */
const migrations = async (): Promise<string[]> =>
  existsSync(join(PACKAGE, "migrations")) ? (await readdir(join(PACKAGE, "migrations"))).toSorted() : [];

/** Writes .aula-cloud/ again, but its state (.wrangler/): wrangler.jsonc, the Worker, the
 * Container, the migrations and the players. */
async function writeProject(list: readonly Player[]): Promise<void> {
  for (const folder of ["src", "licenses", "container", "migrations", "public"]) {
    await rm(join(OUT, folder), { recursive: true, force: true });
  }
  await mkdir(join(OUT, "src"), { recursive: true });
  const template = await readFile(join(PACKAGE, "template/wrangler.jsonc"), "utf8");
  await writeFile(join(OUT, "wrangler.jsonc"), header(VERSION) + template);
  await cp(join(PACKAGE, "template/container"), join(OUT, "container"), { recursive: true });
  await cp(join(PACKAGE, "dist/worker.js"), join(OUT, "src/worker.js"));
  await cp(join(PACKAGE, "dist/licenses"), join(OUT, "licenses"), { recursive: true });
  await cp(join(PACKAGE, "dist/app"), join(OUT, "public/app"), { recursive: true });
  await mkdir(join(OUT, "migrations"));
  for (const file of await migrations()) await cp(join(PACKAGE, "migrations", file), join(OUT, "migrations", file));
  for (const player of list) {
    await cp(player.folder, join(OUT, "public/players", player.version), { recursive: true, dereference: true });
  }
}

/** Checks that the last run was not of a later version, then writes .aula-cloud/. Gives the last
 * run. */
async function write(list: readonly Player[]) {
  const last = await lastRun();
  if (last.version != null && byVersion(last.version, VERSION) > 0) {
    fail(
      `${OUT}/ was written by aula-cloud ${last.version}, and this is ${VERSION}: an install does not go back to an earlier version`,
    );
  }
  await writeProject(list);
  return last;
}

/** The Wrangler that this package depends on. */
const wranglerBin = (): string => join(dirname(require.resolve("wrangler/package.json")), "bin/wrangler.js");

/** Runs Wrangler in .aula-cloud/ with `env`: its exit code and its output, or (with `inherit`) its
 * output in this command's. */
function wrangler(wranglerArgs: string[], env: NodeJS.ProcessEnv, stdio: SpawnSyncOptions["stdio"]) {
  const done = spawnSync(process.execPath, [wranglerBin(), ...wranglerArgs], {
    cwd: OUT,
    env,
    stdio,
    encoding: "utf8",
  });
  // With "inherit", stdout and stderr are null: join() gives "" for them.
  return { status: done.status, output: [done.stdout, done.stderr].join("") };
}

/** Runs Wrangler; stops when it fails. */
function wranglerOk(wranglerArgs: string[], env: NodeJS.ProcessEnv): void {
  if (wrangler(wranglerArgs, env, "inherit").status !== 0) fail(`wrangler ${wranglerArgs.join(" ")} failed`);
}

/** The hosted files of `files` that the local R2 has. Eight Wrangler processes at a time: each is
 * a Node process of its own. */
async function localKeys(files: readonly string[]): Promise<Set<string>> {
  const kept = new Set<string>();
  for (let start = 0; start < files.length; start += 8) {
    const slice = files.slice(start, start + 8);
    const found = await Promise.all(
      slice.map((key) => hasLocal([process.execPath, wranglerBin()], OUT, BUCKET, key, process.env)),
    );
    for (const [index, key] of slice.entries()) if (found[index] === true) kept.add(key);
  }
  return kept;
}

/** Copies the hosted files of `language` of each player into R2, at hosted/<sha256>/<name>. It
 * skips a file that R2 has (`kept` gives them, from the keys of the hosted files); a new one comes
 * from aula's host, and its SHA-256 is checked. The new files go to R2 in one bulk put. The builds
 * and the app's route `/<sha256>/<name>` read them there: their Container cannot reach aula's
 * host. Gives the count copied. */
async function copyHosted(
  list: readonly Player[],
  language: string,
  where: "--local" | "--remote",
  env: NodeJS.ProcessEnv,
  kept: (keys: readonly string[]) => Promise<ReadonlySet<string>>,
): Promise<number> {
  await using temp = await mkdtempDisposable(join(tmpdir(), "aula-hosted-"));
  const files = [...hostedFiles(list, language)];
  const present = await kept(files.map(([key]) => key));
  const puts: { key: string; file: string }[] = [];
  for (const [key, { url, sha256 }] of files) {
    if (present.has(key)) continue;
    const answer = await fetch(url);
    if (!answer.ok) fail(`${url} gave ${String(answer.status)}`);
    const bytes = new Uint8Array(await answer.arrayBuffer());
    if (createHash("sha256").update(bytes).digest("hex") !== sha256) fail(`${url} does not have its SHA-256`);
    const file = join(temp.path, sha256);
    await writeFile(file, bytes);
    puts.push({ key, file });
  }
  if (puts.length === 0) return 0;
  const manifest = join(temp.path, "puts.json");
  await writeFile(manifest, JSON.stringify(puts));
  wranglerOk(["r2", "bulk", "put", BUCKET, "--filename", manifest, where], env);
  for (const { key } of puts) console.log(`copied ${key}`);
  return puts.length;
}

async function deploy(dryRun: boolean): Promise<void> {
  const value = await settings(DEPLOY);
  const list = await players();
  const last = await write(list);
  if (dryRun) {
    const old = list.filter((player) => last.players.includes(player.version));
    const added = list.filter((player) => !last.players.includes(player.version));
    const known = hostedFiles(old, value("AULA_LANGUAGE"));
    const hosted = [...hostedFiles(added, value("AULA_LANGUAGE")).keys()].filter((key) => !known.has(key));
    const written = await readFile(join(OUT, "wrangler.jsonc"), "utf8");
    console.log(
      planText({
        from: last.version,
        to: VERSION,
        players: added.map((player) => player.version),
        hosted: hosted.length,
        language: value("AULA_LANGUAGE"),
        migrations: (await migrations()).filter((file) => !last.migrations.includes(file)),
        diff: lineDiff(last.wrangler, written),
      }),
    );
    return;
  }
  const env = {
    ...process.env,
    CLOUDFLARE_ACCOUNT_ID: value("CLOUDFLARE_ACCOUNT_ID"),
    CLOUDFLARE_API_TOKEN: value("CLOUDFLARE_API_TOKEN"),
  };
  const copied = await copyHosted(list, value("AULA_LANGUAGE"), "--remote", env, () =>
    remoteKeys(fetch, value("CLOUDFLARE_ACCOUNT_ID"), value("CLOUDFLARE_API_TOKEN"), BUCKET, "hosted/"),
  );
  // The migrations that D1 does not have: `migrations list` names each.
  const listed = wrangler(["d1", "migrations", "list", DATABASE, "--remote"], env, "pipe");
  if (listed.status !== 0) fail(`wrangler d1 migrations list failed:\n${listed.output}`);
  const pending = (await migrations()).filter((file) => listed.output.includes(file));
  wranglerOk(["d1", "migrations", "apply", DATABASE, "--remote", "--force"], env);
  // The settings that the Worker reads go as its secrets, in a file that only this run has.
  const secrets = join(OUT, "secrets.json");
  await using removeSecrets = { [Symbol.asyncDispose]: () => rm(secrets, { force: true }) };
  await writeFile(secrets, JSON.stringify(Object.fromEntries(WORKER_SETTINGS.map((name) => [name, value(name)]))));
  wranglerOk(["deploy", "--secrets-file", "secrets.json"], env);
  console.log(
    `copied ${count(copied, "hosted file")} · applied ${count(pending.length, "migration")} · deployed aula-cloud ${VERSION} at ${value("APP_URL")}`,
  );
}

async function dev(): Promise<void> {
  const value = await settings(DEV);
  const list = await players();
  await write(list);
  const vars = {
    ...DEV_URLS,
    AULA_LANGUAGE: value("AULA_LANGUAGE"),
    VISIBILITY: value("VISIBILITY"),
    UPLOAD_SECRET: value("UPLOAD_SECRET"),
  };
  await writeFile(join(OUT, ".dev.vars"), WORKER_SETTINGS.map((name) => `${name}=${vars[name]}\n`).join(""));
  await copyHosted(list, value("AULA_LANGUAGE"), "--local", process.env, localKeys);
  wranglerOk(["d1", "migrations", "apply", DATABASE, "--local", "--force"], process.env);
  wranglerOk(["dev", "--port", String(DEV_PORT), "--ip", "127.0.0.1"], process.env);
}

const args = process.argv.slice(2);
const [command] = args;
if (command === "init") {
  const [, folder, flag, language, ...rest] = args;
  if (folder == null || flag !== "--language" || language == null || rest.length > 0) fail(HELP);
  await init({ mkdir, writeFile }, folder, VERSION, language, randomBytes(32).toString("hex"));
  console.log(`${folder}: an install of aula-cloud ${VERSION}. Set the values of .env, then:\n\n${nextSteps(folder)}`);
} else if (command === "deploy" && (args.length === 1 || (args.length === 2 && args[1] === "--dry-run"))) {
  await deploy(args[1] === "--dry-run");
} else if (command === "dev" && args.length === 1) {
  await dev();
} else if ((command === "help" || command === "--help") && args.length === 1) {
  console.log(HELP);
} else {
  fail(HELP);
}
