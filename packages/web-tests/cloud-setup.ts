// What the tests of aula-cloud (tests/cloud.spec.ts, tests/cloud-sign-in.spec.ts) use: a real Keycloak in
// Docker (the realm of keycloak/), an install of the server of the Playwright project, a fake of aula's
// CDN, a fake npm registry that has the packed aula, a fake GitHub that has the release of its program,
// the sign-in of an MCP client at the OAuth server of the app, and the calls of the MCP server and of git.
//
// There are two servers, and the option `server` of the project chooses one:
// - `wrangler`: the Cloudflare Worker. The install is a company's: a copy of example/ of the packed
//   @beff/aula-cloud, `npm install`, `npx aula-cloud wrangler`. `wrangler dev` (cloud-dev.ts) runs it, with
//   the local URLs in .dev.vars and its Containers in Docker.
// - `image`: the Docker image of crates/aula-cloud-server (`pnpm build:cloud-image`), with a settings file
//   and two volumes. The speech server of the voices is crates/phonon-native-en.
//
// The ports are fixed: the realm puts the app's URL in the audience of its tokens, and
// both servers serve the app at http://localhost:8787. So the cloud projects of
// playwright.config.ts run one test at a time, in one worker: the fixture `cloud` packs the
// packages and starts Keycloak one time.
import { execFileSync, spawn, spawnSync, type SpawnOptions } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { copyFile, cp, mkdir, mkdtempDisposable, readFile, rename, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { text as textOf } from "node:stream/consumers";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath, pathToFileURL } from "node:url";

import { type BrowserContext, expect, test as base } from "@playwright/test";

import { AULA } from "../aula-cli/test/program.ts";
import { PROGRAM_TARGET } from "../dev-scripts/program-target.ts";

export const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const REALMS = fileURLToPath(new URL("keycloak", import.meta.url));
const KEYCLOAK_IMAGE =
  "quay.io/keycloak/keycloak:26.8.2@sha256:8671e6d0c04be1cbad611282a4f01180c548af08a2b028686b00245e90c24406";
const KEYCLOAK = "http://127.0.0.1:8080";
export const ISSUER = `${KEYCLOAK}/realms/aula`;
/** The app and the media origin of the install: one server, two host names. */
export const APP = "http://localhost:8787";
export const MEDIA = "http://127.0.0.1:8787";

/** A child process whose output says when it is ready, until its disposal stops it. */
async function started(command: string, args: string[], options: SpawnOptions, readyLine: string, stop: () => void) {
  const child = spawn(command, args, { ...options, detached: true });
  let output = "";
  // Empty when the child is ready, else why it stopped.
  const stopped = await new Promise<string>((resolve) => {
    const read = (chunk: Buffer) => {
      output += chunk.toString();
      // The time of each step of each build of aula-cloud, in the log of CI as it happens.
      for (const line of chunk.toString().split("\n")) if (line.includes("aula-cloud build ")) console.log(line);
      if (output.includes(readyLine)) resolve("");
    };
    child.stdout?.on("data", read);
    child.stderr?.on("data", read);
    child.on("exit", (code) => resolve(`${command} stopped (${String(code)}):\n${output}`));
  });
  if (stopped !== "") throw new Error(stopped);
  return {
    output,
    /** All its output so far. */
    log: () => output,
    [Symbol.asyncDispose]: async () => {
      // A child that a signal stopped has a signalCode and no exitCode.
      const done = () => child.exitCode != null || child.signalCode != null;
      if (done() || child.pid == null) return;
      const exit = once(child, "exit");
      stop();
      if (!done()) process.kill(-child.pid, "SIGTERM");
      await exit;
    },
  };
}

/** Keycloak in Docker, in dev mode, with the realms of keycloak/. */
function keycloak() {
  const name = `aula-cloud-keycloak-${String(process.pid)}`;
  const args = [
    "run",
    "--rm",
    "--name",
    name,
    "-p",
    "127.0.0.1:8080:8080",
    "-v",
    `${REALMS}:/opt/keycloak/data/import:ro`,
  ];
  // The admin user of the tests uses the admin REST API to revoke the client's offline tokens:
  // the sign-in asks for offline_access, whose tokens survive a browser sign-out.
  const admin = ["-e", "KC_BOOTSTRAP_ADMIN_USERNAME=admin", "-e", "KC_BOOTSTRAP_ADMIN_PASSWORD=admin"];
  return started(
    "docker",
    [...args, ...admin, KEYCLOAK_IMAGE, "start-dev", "--import-realm"],
    {},
    "Listening on:",
    () => execFileSync("docker", ["rm", "-f", name], { stdio: "ignore" }),
  );
}

/** Runs `command` in `cwd`, with its output in the test's. */
const run = (command: string, args: string[], cwd: string) =>
  execFileSync(command, args, { cwd, stdio: "inherit", timeout: 180_000 });

const WRANGLER_ENV = { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "true" };

/** The server of the tests while it runs. */
interface Running extends AsyncDisposable {
  /** All its output so far. */
  readonly log: () => string;
}

/** A sentence that a server asked its provider of voices to speak. */
export interface SpeechCall {
  /** The id of the cloud voice. */
  readonly voice: string;
  readonly text: string;
}

/** A word that no provider of voices of the tests speaks: `DevAI` of `aula-cloud wrangler --dev` has the
 * same. */
const UNSPOKEN = /xyzzy/i;

/** `server`, whose output goes to the file `log` of the test's results when it stops. */
const logged = (server: Running, log: string): Running => ({
  log: server.log,
  [Symbol.asyncDispose]: async () => {
    await server[Symbol.asyncDispose]();
    await writeFile(test.info().outputPath(log), server.log());
  },
});

/** Runs `wrangler dev` in the install `app` (cloud-dev.ts), with the fake servers of the tests in place of
 * aula's host, npm's registry and GitHub. Its output has the logs of the Worker and of the builds. */
async function wranglerDev(app: string, { host, npm, releases }: Fakes): Promise<Running> {
  const dev = await started(
    process.execPath,
    [fileURLToPath(new URL("cloud-dev.ts", import.meta.url)), app, host.url, npm.url, releases.url],
    { cwd: app, env: WRANGLER_ENV },
    "The cloud Worker is ready",
    () => undefined,
  );
  return logged(dev, "wrangler-dev.log");
}

/** Calls `method` of `target`, an object of Wrangler's API, with `args`. */
async function call(target: unknown, method: string, ...args: unknown[]): Promise<unknown> {
  const found: unknown = Reflect.get(Object(target), method);
  if (typeof found !== "function") throw new Error(`Wrangler's API has no ${method}`);
  return await Reflect.apply(found, target, args);
}

/** The files and the database of an install: the local R2 and D1 of `wrangler dev`, or the volumes of
 * the image. The keys and the tables are those of docs/contracts/stored-data.md. */
interface LocalState {
  /** Whether the file `key` is stored. */
  hasFile(key: string): Promise<boolean>;
  /** The rows of `sql` (one statement). */
  rows(sql: string): Promise<Record<string, unknown>[]>;
  /** Runs `sql` (one statement). */
  run(sql: string): Promise<void>;
  /** The cache of git (the KV namespace `CACHE`), or null when the server has no cache. */
  readonly cache:
    | {
        /** The value of `key`, or null when it has none. */
        get(key: string): Promise<string | null | undefined>;
        /** Deletes `key`: simulates a cache that is behind git. */
        delete(key: string): Promise<void>;
      }
    | null
    | undefined;
}

/** An install of the server of the project. */
interface Install extends AsyncDisposable {
  readonly state: LocalState;
  /** Starts the server on the data of the install. */
  start(): Promise<Running>;
  /** Deploys the server again, as version `to` of aula-cloud in place of `from`. It runs. */
  deploy(from: string, to: string): Promise<void>;
}

const objectsOf = (rows: readonly unknown[]): Record<string, unknown>[] =>
  rows.flatMap((row) => (row != null && typeof row === "object" ? [Object.fromEntries(Object.entries(row))] : []));

/** The local state of the wrangler install `app`, in its .wrangler/state/v3, through one Workers runtime of Wrangler's
 * getPlatformProxy for the whole test: a command of Wrangler for each read takes about 1.3 s. Its
 * config has only the bucket, the database and the cache namespace of the generated config (the
 * bucket that writeWrangler names, and the database and namespace with no ID): getPlatformProxy
 * cannot start the Worker of aula-cloud. Another workerd on the same SQLite files sees the writes
 * of `wrangler dev`. */
async function wranglerState(app: string): Promise<LocalState & AsyncDisposable> {
  const config = join(app, "local-state.json");
  await writeFile(
    config,
    JSON.stringify({
      name: "aula-cloud",
      compatibility_date: "2026-12-01",
      r2_buckets: [{ binding: "BUNDLES", bucket_name: "aula-cloud-bundles" }],
      d1_databases: [{ binding: "DB" }],
      kv_namespaces: [{ binding: "CACHE" }],
    }),
  );
  const api: unknown = await import(pathToFileURL(join(app, "node_modules/wrangler/wrangler-dist/cli.js")).href);
  const proxy = await call(api, "getPlatformProxy", {
    configPath: config,
    persist: { path: join(app, ".wrangler/state/v3") },
  });
  const env: unknown = Reflect.get(Object(proxy), "env");
  const bucket: unknown = Reflect.get(Object(env), "BUNDLES");
  const db: unknown = Reflect.get(Object(env), "DB");
  const cache: unknown = Reflect.get(Object(env), "CACHE");
  const statement = (sql: string) => call(db, "prepare", sql);
  return {
    hasFile: async (key) => (await call(bucket, "head", key)) != null,
    async rows(sql) {
      const results: unknown = Reflect.get(Object(await call(await statement(sql), "all")), "results");
      return Array.isArray(results) ? objectsOf(results) : [];
    },
    async run(sql) {
      await call(await statement(sql), "run");
    },
    cache: {
      async get(key) {
        const value = await call(cache, "get", key);
        return typeof value === "string" ? value : null;
      },
      async delete(key) {
        await call(cache, "delete", key);
      },
    },
    [Symbol.asyncDispose]: async () => {
      await call(proxy, "dispose");
    },
  };
}

/** The state of an install of the image, in its volumes. */
function volumesState(data: string, builds: string): LocalState {
  const open = () => new DatabaseSync(join(data, "aula-cloud.sqlite"), { timeout: 5000 });
  return {
    hasFile: (key) => Promise.resolve(existsSync(join(builds, "files", key))),
    rows: (sql) => {
      using database = open();
      return Promise.resolve(objectsOf(database.prepare(sql).all()));
    },
    run: (sql) => {
      using database = open();
      database.exec(sql);
      return Promise.resolve();
    },
    cache: null,
  };
}

/** An install of the image `aula-cloud` in the folder `app`: its settings file and its volumes. The
 * container has the network of this machine: the issuer and the fakes are at 127.0.0.1. It runs as the
 * user of the tests, who then reads the volumes. */
export async function installImage(
  app: string,
  issuer: string,
  limits: InstallLimits,
  fakes: (Fakes & { readonly speech: string }) | null | undefined,
): Promise<Install> {
  const data = join(app, "data");
  const builds = join(app, "builds");
  for (const volume of [data, builds]) await mkdir(volume, { recursive: true });
  const settings = join(app, "aula-cloud.jsonc");
  const sources =
    fakes == null
      ? undefined
      : {
          npm: `${fakes.npm.url}/`,
          releases: `${fakes.releases.url}/lucasavila00/aula/releases/download/`,
          cdn: fakes.host.url,
        };
  await writeFile(
    settings,
    JSON.stringify(
      {
        app: APP,
        media: MEDIA,
        issuer,
        clientId: CLIENT_ID,
        language: "en",
        data: "/data",
        builds: "/builds",
        speech: fakes?.speech ?? "http://127.0.0.1:9",
        limits,
        sources,
      },
      null,
      2,
    ),
  );
  const user = `${String(process.getuid?.())}:${String(process.getgid?.())}`;
  const options = ["--rm", "--network", "host", "--user", user, "-e", "OIDC_CLIENT_SECRET"];
  const mounts = [
    "-v",
    `${settings}:/etc/aula-cloud/aula-cloud.jsonc:ro`,
    "-v",
    `${data}:/data`,
    "-v",
    `${builds}:/builds`,
  ];
  const env = { ...process.env, OIDC_CLIENT_SECRET: CLIENT_SECRET };
  // `docker run` gives the container the signal that stops it.
  const container = () =>
    started("docker", ["run", ...options, ...mounts, "aula-cloud"], { env }, "aula-cloud is ready", () => undefined);
  let running: Running | null | undefined;
  let before = "";
  return {
    state: volumesState(data, builds),
    start: async () => {
      running = await container();
      return logged(
        {
          log: () => before + (running?.log() ?? ""),
          [Symbol.asyncDispose]: async () => running?.[Symbol.asyncDispose](),
        },
        "aula-cloud.log",
      );
    },
    // The image of the new version: this one, with another version of the web app.
    deploy: async (from, to) => {
      const about = "/opt/aula-cloud/app.json";
      const text = execFileSync("docker", ["run", "--rm", "--entrypoint", "cat", "aula-cloud", about], {
        encoding: "utf8",
      });
      const next = text.replace(`"version":"${from}"`, `"version":"${to}"`);
      if (next === text) throw new Error(`the image is not of aula-cloud ${from}`);
      await writeFile(join(app, "app.json"), next);
      mounts.push("-v", `${join(app, "app.json")}:${about}:ro`);
      await running?.[Symbol.asyncDispose]();
      before += running?.log() ?? "";
      running = await container();
    },
    [Symbol.asyncDispose]: () => Promise.resolve(),
  };
}

/** The speech server of the voices of the image: phonon-native-en, behind a server that records each
 * sentence and does not speak `UNSPOKEN`. Its files are in the asset cache. */
async function speechServer(): Promise<{
  url: string;
  calls: SpeechCall[];
  [Symbol.asyncDispose]: () => Promise<void>;
}> {
  const program = join(ROOT, "target", PROGRAM_TARGET, "release/phonon-native-en");
  const phonon = await started(program, ["127.0.0.1:0", ASSETS], {}, "listening on ", () => undefined);
  const origin = /listening on (\S+)/.exec(phonon.output)?.[1] ?? "";
  const calls: SpeechCall[] = [];
  const speak = async (request: IncomingMessage, response: ServerResponse) => {
    const text = await textOf(request);
    calls.push({ voice: `cloud-${new URL(request.url ?? "", origin).searchParams.get("voice") ?? ""}`, text });
    if (UNSPOKEN.test(text)) {
      response.writeHead(500).end(`the dev AI fails the text "${text}"`);
      return;
    }
    const answer = await fetch(`${origin}${request.url ?? ""}`, { method: request.method ?? "GET", body: text });
    response.writeHead(answer.status, { "Content-Type": answer.headers.get("content-type") ?? "text/plain" });
    response.end(Buffer.from(await answer.arrayBuffer()));
  };
  const server = createServer((request, response) => void speak(request, response));
  const { url, [Symbol.asyncDispose]: close } = await listening(server);
  return {
    url,
    calls,
    [Symbol.asyncDispose]: async () => {
      await close();
      await phonon[Symbol.asyncDispose]();
    },
  };
}

/** A fake aula host of the cloud tests (in place of aula's host): it serves each hosted file
 * (`/aula-cdn/<key>`) that the asset cache has, other bytes for a path of `corrupt`, and 404 for
 * another path. It records each path that the Worker asks for. */
export interface FakeHost {
  readonly url: string;
  /** The paths requested, in order. */
  readonly requests: string[];
  /** The paths that get other bytes than the asset cache has. */
  readonly corrupt: Set<string>;
}

/** Starts the fake aula host at a free local port. */
async function fakeHost(): Promise<{ host: FakeHost; [Symbol.asyncDispose]: () => Promise<void> }> {
  const requests: string[] = [];
  const corrupt = new Set<string>();
  const server = createServer((request, response) => {
    const path = request.url ?? "";
    requests.push(path);
    const file = corrupt.has(path) ? null : findHosted(path);
    if (file == null && !corrupt.has(path)) {
      response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      response.end("not found\n");
      return;
    }
    const bytes = file == null ? new TextEncoder().encode("not the bytes of this file\n") : readFileSync(file);
    response.writeHead(200, { "Content-Type": "application/octet-stream", "Content-Length": String(bytes.length) });
    response.end(bytes);
  });
  const { url, [Symbol.asyncDispose]: close } = await listening(server);
  return { host: { url, requests, corrupt }, [Symbol.asyncDispose]: close };
}

/** Starts `server` at a free local port, and gives its URL. */
export async function listening(server: Server): Promise<{ url: string; [Symbol.asyncDispose]: () => Promise<void> }> {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address == null || typeof address === "string") throw new Error("a server of the tests has no port");
  return {
    url: `http://127.0.0.1:${String(address.port)}`,
    [Symbol.asyncDispose]: async () => {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

/** npm's registry of the cloud tests: it has the packed aula and CLI of this checkout at their version,
 * which npm does not have or has with other bytes, and the kit of the videos. Each other request goes on
 * to npm. */
export interface FakeNpm {
  readonly url: string;
  /** The paths requested, in order. */
  readonly requests: string[];
  /** Publishes the package of the archive `tgz`, as `version` when it has another one in its package.json.
   * Gives its package.json. */
  publish(tgz: string, version?: string | null | undefined): Promise<object>;
}

const NPM = "https://registry.npmjs.org";

/** Starts the fake npm registry at a free local port. */
async function fakeNpm(): Promise<{ npm: FakeNpm; [Symbol.asyncDispose]: () => Promise<void> }> {
  const requests: string[] = [];
  /** The answer of each path of the published packages. */
  const published = new Map<string, string | Uint8Array>();
  /** The published versions of each package. */
  const packages = new Map<string, Record<string, object>>();
  const server = createServer((request, response) => {
    const path = decodeURIComponent(request.url ?? "");
    requests.push(path);
    const own = published.get(path);
    if (own != null) {
      response.end(own);
      return;
    }
    const versions = packages.get(path.slice(1));
    void fetch(`${NPM}${request.url ?? ""}`, { headers: { accept: request.headers.accept ?? "*/*" } }).then(
      async (answer) => {
        const bytes = Buffer.from(await answer.arrayBuffer());
        if (versions != null) {
          // The versions of npm too: a repository can have a released aula.
          const released: unknown = answer.ok
            ? Reflect.get(Object(JSON.parse(bytes.toString("utf8"))), "versions")
            : {};
          const [latest] = Object.keys(versions);
          const all = { ...Object(released), ...versions };
          response.end(JSON.stringify({ name: path.slice(1), "dist-tags": { latest }, versions: all }));
          return;
        }
        response.writeHead(answer.status, { "Content-Type": answer.headers.get("content-type") ?? "text/plain" });
        response.end(bytes);
      },
    );
  });
  const { url, [Symbol.asyncDispose]: close } = await listening(server);
  const publish = async (tgz: string, as?: string | null | undefined): Promise<object> => {
    const manifest: unknown = JSON.parse(
      execFileSync("tar", ["-xOzf", tgz, "package/package.json"], { encoding: "utf8" }),
    );
    const bytes = await readFile(tgz);
    const name = String(Reflect.get(Object(manifest), "name"));
    const version = as ?? String(Reflect.get(Object(manifest), "version"));
    const archive = `/${name}/-/${name.split("/").at(-1) ?? ""}-${version}.tgz`;
    const integrity = `sha512-${createHash("sha512").update(bytes).digest("base64")}`;
    const answer = { ...Object(manifest), version, dist: { tarball: `${NPM}${archive}`, integrity } };
    published.set(archive, bytes);
    published.set(`/${name}/${version}`, JSON.stringify(answer));
    packages.set(name, { ...packages.get(name), [version]: answer });
    return Object(manifest);
  };
  return { npm: { url, requests, publish }, [Symbol.asyncDispose]: close };
}

/** The releases of aula on GitHub, for the cloud tests: the program of this checkout at its version, and
 * a release `BAD_PROGRAM` whose program does not have its SHA-256. */
export interface FakeReleases {
  readonly url: string;
  /** The paths requested, in order. */
  readonly requests: string[];
}

/** A version of aula that npm does not have, and whose program has other bytes than its release says. */
export const BAD_PROGRAM = "99.0.1";

/** The version of example-kit on the fake npm registry. */
export const KIT_VERSION = "1.0.0";

/** The archive of the program of aula `version`. */
const archiveOf = (version: string): string => `aula-${version}-linux-x64.tar.gz`;

/** Starts the fake GitHub at a free local port, with the program of the checkout in `folder`. */
async function fakeReleases(
  folder: string,
): Promise<{ releases: FakeReleases; [Symbol.asyncDispose]: () => Promise<void> }> {
  const { version }: { version: string } = JSON.parse(
    await readFile(join(ROOT, "packages/aula-cli/package.json"), "utf8"),
  );
  const program = `aula-${version}`;
  await copyFile(AULA, join(folder, program));
  await runAsync("tar", ["-czf", `${program}.tar.gz`, program], folder);
  const archive = await readFile(join(folder, `${program}.tar.gz`));
  const sha256 = createHash("sha256").update(archive).digest("hex");
  const releases = "/lucasavila00/aula/releases/download";
  const files = new Map<string, string | Uint8Array>([
    [`${releases}/v${version}/SHA256SUMS`, `${sha256}  ${archiveOf(version)}\n`],
    [`${releases}/v${version}/${archiveOf(version)}`, archive],
    [`${releases}/v${BAD_PROGRAM}/SHA256SUMS`, `${sha256}  ${archiveOf(BAD_PROGRAM)}\n`],
    [`${releases}/v${BAD_PROGRAM}/${archiveOf(BAD_PROGRAM)}`, "other bytes"],
  ]);
  const requests: string[] = [];
  const server = createServer((request, response) => {
    const path = request.url ?? "";
    requests.push(path);
    const found = files.get(path);
    response.writeHead(found == null ? 404 : 200);
    response.end(found);
  });
  const { url, [Symbol.asyncDispose]: close } = await listening(server);
  return { releases: { url, requests }, [Symbol.asyncDispose]: close };
}

/** Runs `command` in `cwd` to its end, with its output in the test's. */
function runAsync(command: string, args: string[], cwd: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, stdio: "inherit" });
    child.on("error", reject);
    child.on("exit", (code, signal) => {
      if (code === 0) resolve();
      else
        reject(
          new Error(
            `${command} ${args.join(" ")} stopped (${code == null ? `signal ${String(signal)}` : `exit ${String(code)}`})`,
          ),
        );
    });
  });
}

/** Packs `files` of the folder `from` into `out` with npm, from a copy: `from` does not change.
 * `manifest`: the package.json of the package, in place of the one of `from`, with the
 * repository's LICENSE. */
async function packCopy(
  from: string,
  files: readonly string[],
  manifest: string | null | undefined,
  folder: string,
  out: string,
): Promise<void> {
  await using stage = await mkdtempDisposable(join(folder, "stage-"));
  for (const file of files) {
    if (existsSync(join(from, file))) await cp(join(from, file), join(stage.path, file), { recursive: true });
  }
  if (manifest != null) {
    await writeFile(join(stage.path, "package.json"), manifest);
    await cp(join(ROOT, "LICENSE"), join(stage.path, "LICENSE"));
  }
  const name = execFileSync("npm", ["pack", stage.path, "--pack-destination", folder], { encoding: "utf8" });
  await rename(join(folder, name.trim().split("\n").at(-1) ?? ""), out);
}

/** Packs the published package `name` of packages/ (built) into `out`, as `pnpm pack` does: the
 * published manifest (package.publish.json, that its build wrote, or else package.json), its files
 * and the repository's LICENSE. The prepack of a package would swap the package.json of the
 * workspace for a moment, and a test next to this one would then load the package from its dist/. */
async function packPublished(name: string, folder: string, out: string): Promise<void> {
  const from = join(ROOT, "packages", name);
  const publish = join(from, "package.publish.json");
  const manifest = await readFile(existsSync(publish) ? publish : join(from, "package.json"), "utf8");
  const files: unknown = Reflect.get(Object(JSON.parse(manifest)), "files");
  if (!Array.isArray(files)) throw new Error(`the package.publish.json of ${name} has no files`);
  await packCopy(from, files.map(String), manifest, folder, out);
}

/** Builds and packs aula-cloud into `folder`: its archive. */
async function packCloud(folder: string): Promise<string> {
  const cloud = join(folder, "aula-cloud.tgz");
  await runAsync("pnpm", ["--filter", "@beff/aula-cloud", "build"], ROOT);
  await packPublished("aula-cloud", folder, cloud);
  return cloud;
}

/** Builds and packs @beff/aula, @beff/aula-cli and example-kit into `folder`. No step changes a package.json of
 * the workspace: the other groups run next to the cloud tests. */
async function packPackages(folder: string): Promise<{ aula: string; cli: string; kit: string }> {
  const aula = join(folder, "aula.tgz");
  const cli = join(folder, "aula-cli.tgz");
  const kit = join(folder, "example-kit.tgz");
  await Promise.all([
    runAsync("pnpm", ["--filter", "@beff/aula", "build"], ROOT),
    runAsync("node", ["packages/aula-cli/scripts/bundle.ts"], ROOT),
  ]);
  const from = join(ROOT, "examples/example-kit");
  const files = readdirSync(from).filter((file) => file.endsWith(".ts"));
  const manifest = { name: "example-kit", version: KIT_VERSION, type: "module", exports: { ".": "./index.ts" } };
  await Promise.all([
    packPublished("aula", folder, aula),
    packPublished("aula-cli", folder, cli),
    packCopy(from, files, JSON.stringify(manifest), folder, kit),
  ]);
  return { aula, cli, kit };
}

/** The server that a project tests. */
export type CloudServer = "wrangler" | "image";

/** The servers of the tests in place of aula's host, npm's registry and GitHub. */
interface Fakes {
  readonly host: FakeHost;
  readonly npm: FakeNpm;
  readonly releases: FakeReleases;
}

/** What the tests of aula-cloud use. */
export interface Cloud extends Fakes {
  readonly server: CloudServer;
  readonly issuer: Promise<{ output: string }>;
  /** Makes an install of the server in the folder `app`. */
  install(app: string, limits: InstallLimits): Promise<Install>;
  /** The sentences that the voices of the image spoke so far. The Worker logs its calls. */
  readonly speechCalls: readonly SpeechCall[];
  /** Builds and packs what a repository in git installs: @beff/aula, @beff/aula-cli and example-kit. */
  packages(): Promise<{ aula: string; cli: string; kit: string }>;
  /** Packs @beff/aula-cli with only its package.json, with `version`. */
  otherCli(manifest: object, version: string): Promise<string>;
}

/** The test of aula-cloud, with the fixture `cloud` of its worker: the server of the project, the fake
 * servers, and Keycloak, which starts while aula-cloud is packed. All stop when the worker stops. */
export const test = base.extend<object, { server: CloudServer; cloud: Cloud }>({
  server: ["wrangler", { option: true, scope: "worker" }],
  cloud: [
    async ({ server }, use) => {
      await using folder = await mkdtempDisposable(join(tmpdir(), "aula-cloud-packed-"));
      const issuer = keycloak();
      await using _stopIssuer = { [Symbol.asyncDispose]: async () => (await issuer)[Symbol.asyncDispose]() };
      const packed = server === "wrangler" ? await packCloud(folder.path) : null;
      await using host = await fakeHost();
      await using npm = await fakeNpm();
      await using github = await fakeReleases(folder.path);
      await using speech = server === "image" ? await speechServer() : null;
      const fakes: Fakes = { host: host.host, npm: npm.npm, releases: github.releases };
      await use({
        ...fakes,
        server,
        issuer,
        install: (app, limits) =>
          packed == null
            ? installImage(app, ISSUER, limits, speech == null ? null : { ...fakes, speech: speech.url })
            : installWrangler(app, packed, limits, fakes),
        speechCalls: speech?.calls ?? [],
        packages: () => packPackages(folder.path),
        otherCli: async (manifest, version) => {
          await using empty = await mkdtempDisposable(join(folder.path, "cli-"));
          const out = join(folder.path, `aula-cli-${createHash("sha256").update(version).digest("hex")}.tgz`);
          // Not npm: it does not pack a version that is not x.y.z.
          await mkdir(join(empty.path, "package"));
          const bare = { ...manifest, version, bin: {}, dependencies: {}, peerDependencies: {} };
          await writeFile(join(empty.path, "package/package.json"), JSON.stringify(bare));
          await runAsync("tar", ["-czf", out, "package"], empty.path);
          return out;
        },
      });
    },
    { scope: "worker", timeout: 300_000 },
  ],
});

/** The Wrangler config that `npx aula-cloud wrangler` writes in an install. */
const GENERATED_CONFIG = ".aula-cloud/wrangler.jsonc";

/** The test client of the Keycloak of the tests. */
export const CLIENT_ID = "aula-cloud";

/** The secret of the test client of the Keycloak of the tests: it also signs the media tokens of
 * the app. */
export const CLIENT_SECRET = "the client secret of the tests";

/** The settings of `wrangler dev` (.dev.vars of the install): the local URLs and issuer, and the
 * secret of the client. They win over the vars of the generated config. The client of the Keycloak of
 * the tests is a test client: its secret is not secret. */
const DEV_VARS: Readonly<Record<string, string>> = {
  APP_URL: APP,
  MEDIA_URL: MEDIA,
  OIDC_ISSUER: ISSUER,
  OIDC_CLIENT_SECRET: CLIENT_SECRET,
};

/** The limits of an install (`limits` of aula-cloud.jsonc). */
interface InstallLimits {
  readonly buildsPerPersonPerHour: number;
  readonly buildsAtOnce: number;
  readonly tokensPerPersonPerHour: number;
  readonly toolCallsPerPersonPerHour: number;
}

/** The limits of an install of a test that builds nothing. */
export const LOW_LIMITS: InstallLimits = {
  buildsPerPersonPerHour: 1,
  buildsAtOnce: 1,
  tokensPerPersonPerHour: 1,
  toolCallsPerPersonPerHour: 1,
};

/** Rewrites `limits` in aula-cloud.jsonc of an install `app`. */
async function writeLimits(app: string, limits: InstallLimits): Promise<void> {
  const settings = join(app, "aula-cloud.jsonc");
  const text = await readFile(settings, "utf8");
  const block = [
    '  "limits": {',
    `    "buildsPerPersonPerHour": ${String(limits.buildsPerPersonPerHour)},`,
    `    "buildsAtOnce": ${String(limits.buildsAtOnce)},`,
    `    "tokensPerPersonPerHour": ${String(limits.tokensPerPersonPerHour)},`,
    `    "toolCallsPerPersonPerHour": ${String(limits.toolCallsPerPersonPerHour)}`,
    "  }",
  ].join("\n");
  const existing = /  "limits": \{[\s\S]*?\n  \}/;
  const has = existing.test(text);
  const next = has ? text.replace(existing, block) : text.replace(/\n}\s*$/, `,\n${block}\n}\n`);
  if (!has && next === text) throw new Error("aula-cloud.jsonc has no place for limits");
  await writeFile(settings, next);
}

/** Runs `npx aula-cloud wrangler --dev` in `app` and names the R2 bucket of the generated config:
 * the local state (wranglerState) names a bucket, and a local bucket with no
 * name has none. */
async function writeWrangler(app: string): Promise<void> {
  run("npx", ["aula-cloud", "wrangler", "--dev"], app);
  const config = await readFile(join(app, GENERATED_CONFIG), "utf8");
  const named = config.replace(
    '{ "binding": "BUNDLES" }',
    '{ "binding": "BUNDLES", "bucket_name": "aula-cloud-bundles" }',
  );
  if (named === config) throw new Error("the generated Wrangler config has no R2 binding BUNDLES");
  await writeFile(join(app, GENERATED_CONFIG), named);
}

/** The constant of the Inertia version `semver` in the bundled worker.js of @beff/aula-cloud
 * (cloudVersion of aula-cloud-worker's inertia.ts). */
const versionInWorker = (semver: string): string => `var cloudVersion = () => ${JSON.stringify(semver)};`;

/** An install in `app`, as a company makes it: a copy of example/ of @beff/aula-cloud, with
 * `cloud` (the packed @beff/aula-cloud) in place of the one on npm, after `npm install` and `npx
 * aula-cloud wrangler`, the tables of the local D1 database, and the .dev.vars of `wrangler dev`.
 * Its aula-cloud.jsonc has `limits`. */
async function installWrangler(app: string, cloud: string, limits: InstallLimits, fakes: Fakes): Promise<Install> {
  await cp(join(ROOT, "packages/aula-cloud/example"), app, { recursive: true });
  const project: unknown = JSON.parse(await readFile(join(app, "package.json"), "utf8"));
  Reflect.set(Object(Reflect.get(Object(project), "dependencies")), "@beff/aula-cloud", `file:${cloud}`);
  await writeFile(join(app, "package.json"), JSON.stringify(project, null, 2));
  await writeFile(
    join(app, ".dev.vars"),
    Object.entries(DEV_VARS)
      .map(([name, value]) => `${name}=${value}\n`)
      .join(""),
  );
  await writeLimits(app, limits);
  run("npm", ["install", "--no-audit", "--no-fund"], app);
  await writeWrangler(app);
  const local = ["--local", "--persist-to", ".wrangler/state", "--config", GENERATED_CONFIG];
  run("npx", ["wrangler", "d1", "migrations", "apply", "DB", ...local], app);
  const state = await wranglerState(app);
  return {
    state,
    start: () => wranglerDev(app, fakes),
    // `wrangler dev` loads the Worker again when its file changes.
    deploy: async (from, to) => {
      const file = join(app, "node_modules/@beff/aula-cloud/dist/worker.js");
      const code = await readFile(file, "utf8");
      expect(code.split(versionInWorker(from)).length - 1).toBe(1);
      await writeFile(file, code.replace(versionInWorker(from), versionInWorker(to)));
    },
    [Symbol.asyncDispose]: state[Symbol.asyncDispose],
  };
}

/** aula's asset cache (`AULA_CACHE`, or ~/.cache/aula/assets): CI keeps it between runs. */
const ASSETS = process.env["AULA_CACHE"] ?? join(homedir(), ".cache/aula/assets");

/** The SHA-256 of each file of aula's host, by its path (the rows of `aula-cdn/hosted.tsv`). */
const HOSTED_SHA256 = new Map(
  readFileSync(join(ROOT, "crates/aula-cdn/hosted.tsv"), "utf8")
    .split("\n")
    .slice(1)
    .map((line) => line.split("\t"))
    .map(([key = "", sha256 = ""]) => [`/${key}`, sha256]),
);

/** The file at `path` (`/aula-cdn/<key>`) of aula's host, from the folder of its SHA-256 in the
 * asset cache, which `pnpm --filter web-tests sites` fills. Null when the host or the cache does not
 * have it. */
export function findHosted(path: string): string | null | undefined {
  const sha256 = path.startsWith("/aula-cdn/") ? HOSTED_SHA256.get(path) : null;
  if (sha256 == null) return null;
  const folder = join(ASSETS, sha256);
  const [name] = existsSync(folder) ? readdirSync(folder) : [];
  return name == null ? null : join(folder, name);
}

/** A local HTTP server at a free port that answers the callback of an MCP client with "signed
 * in". The browser of the sign-in never loads a page of another host, and the port is not one
 * that Chromium blocks as unsafe (9). */
async function callbackServer(): Promise<{ url: string; [Symbol.asyncDispose]: () => Promise<void> }> {
  const server = createServer((_request, response) => {
    response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    response.end("signed in");
  });
  const { url, [Symbol.asyncDispose]: close } = await listening(server);
  return { url: `${url}/callback`, [Symbol.asyncDispose]: close };
}

/** The tokens of the app that /token gives an MCP client. */
export interface Tokens {
  readonly access: string;
  readonly refresh: string;
  readonly expiresIn: number;
}

const fetchTimeout = (seconds: number): AbortSignal => AbortSignal.timeout(seconds * 1000);

/** The answer of /token of the app to `grant`: its status, and the tokens or the error. */
export async function appToken(
  grant: Record<string, string>,
): Promise<{ status: number; tokens: Tokens | null | undefined; error: string | null | undefined }> {
  const answer = await fetch(`${APP}/token`, {
    method: "POST",
    body: new URLSearchParams(grant),
    signal: fetchTimeout(120),
  });
  const json: unknown = await answer.json();
  const field = (name: string): unknown => Reflect.get(Object(json), name);
  const access = field("access_token");
  const refresh = field("refresh_token");
  return {
    status: answer.status,
    tokens:
      typeof access === "string" && typeof refresh === "string"
        ? { access, refresh, expiresIn: Number(field("expires_in")) }
        : null,
    error: typeof field("error") === "string" ? String(field("error")) : null,
  };
}

/** An MCP client that signs in at the app as Claude Code does, with no client ID or port of its
 * own: it registers (/register), the person allows it and signs in at Keycloak as alice in
 * `context` (a browser context of its own: the web app signs in in another), and the client takes
 * the tokens of the code (/token). */
export async function signIn(context: BrowserContext): Promise<{ client: string } & Tokens> {
  await using callback = await callbackServer();
  const registered = await fetch(`${APP}/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client_name: "the MCP client of the tests",
      redirect_uris: [callback.url],
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    }),
  });
  expect(registered.status).toBe(201);
  const client = String(Reflect.get(Object(await registered.json()), "client_id"));
  const verifier = randomBytes(32).toString("base64url");
  const authorize = new URL(`${APP}/authorize`);
  for (const [name, value] of [
    ["response_type", "code"],
    ["client_id", client],
    ["redirect_uri", callback.url],
    ["code_challenge", createHash("sha256").update(verifier).digest("base64url")],
    ["code_challenge_method", "S256"],
    ["state", "the state of the client"],
    ["resource", `${APP}/mcp`],
  ] as const) {
    authorize.searchParams.set(name, value);
  }
  const page = await context.newPage();
  await page.goto(authorize.href, { timeout: 60_000 });
  await expect(page.getByText("Allow the MCP client of the tests to use aula-cloud?")).toBeVisible();
  await expect(page.getByText("An app on your computer")).toBeVisible();
  await page.getByRole("button", { name: "Allow" }).click();
  const back = (url: URL) => url.href.startsWith(`${callback.url}?`);
  await page.waitForURL((url) => back(url) || url.href.startsWith(`${ISSUER}/protocol/openid-connect/auth`), {
    timeout: 60_000,
  });
  if (!back(new URL(page.url()))) {
    await page.locator("#username").fill("alice");
    await page.locator("#password").fill("alice");
    await page.locator("#kc-login").click();
    await page.waitForURL(back, { timeout: 60_000 });
  }
  const returned = new URL(page.url()).searchParams;
  await page.close();
  expect(returned.get("state")).toBe("the state of the client");
  const { status, tokens } = await appToken({
    grant_type: "authorization_code",
    code: returned.get("code") ?? "",
    redirect_uri: callback.url,
    client_id: client,
    code_verifier: verifier,
  });
  expect(status).toBe(200);
  if (tokens == null) throw new Error("/token gave no tokens for the code");
  return { client, ...tokens };
}

/** A session cookie of the web app for `context`, after its sign-in at the issuer as alice: the
 * issuer access token, which the app keeps in its `aula-session` cookie. The MCP access token is an
 * opaque token of the OAuth server of the app, not an issuer token, so the web app does not accept
 * it as a session. */
export async function webSession(context: BrowserContext): Promise<string> {
  const page = await context.newPage();
  try {
    await page.goto(`${APP}/login?next=%2F`, { timeout: 60_000 });
    if (page.url().startsWith(`${ISSUER}/protocol/openid-connect/auth`)) {
      await page.locator("#username").fill("alice");
      await page.locator("#password").fill("alice");
      await page.locator("#kc-login").click();
    }
    await page.waitForURL(`${APP}/`, { timeout: 60_000 });
  } finally {
    await page.close();
  }
  const session = (await context.cookies(APP)).find((one) => one.name === "aula-session")?.value;
  if (session == null || session === "") throw new Error("the web app signed in with no aula-session cookie");
  return session;
}

/** Ends the sessions of alice at the issuer for the app's client: revokes her consent and offline
 * tokens through the admin API of Keycloak. A browser sign-out keeps offline tokens alive. */
export async function endIssuerSession(): Promise<void> {
  const token = await fetch(`${KEYCLOAK}/realms/master/protocol/openid-connect/token`, {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "password",
      client_id: "admin-cli",
      username: "admin",
      password: "admin",
    }),
    signal: fetchTimeout(30),
  });
  expect(token.status).toBe(200);
  const admin = String(Reflect.get(Object(await token.json()), "access_token"));
  const headers = { Authorization: `Bearer ${admin}` };
  const answer = await fetch(`${KEYCLOAK}/admin/realms/aula/users?username=alice&exact=true`, {
    headers,
    signal: fetchTimeout(30),
  });
  expect(answer.status).toBe(200);
  const listed: unknown = await answer.json();
  const first: unknown = Array.isArray(listed) ? listed[0] : null;
  const id = Reflect.get(Object(first), "id");
  if (typeof id !== "string" || id === "") throw new Error("Keycloak has no user alice");
  const revoked = await fetch(`${KEYCLOAK}/admin/realms/aula/users/${encodeURIComponent(id)}/consents/aula-cloud`, {
    method: "DELETE",
    headers,
    signal: fetchTimeout(30),
  });
  expect(revoked.status).toBe(204);
}

/** A call of the MCP server, with the token `bearer`. */
export const mcp = (bearer: string | null | undefined, method: string, params: object) =>
  fetch(`${APP}/mcp`, {
    method: "POST",
    // A fresh connection for each call: a long git clone can outlive the idle keep-alive socket.
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Connection: "close",
      ...(bearer == null ? {} : { Authorization: `Bearer ${bearer}` }),
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });

/** The answer of the tool `name`: its text, and whether it refused. */
export async function tool(bearer: string, name: string, args: object): Promise<{ text: string; refused: boolean }> {
  const answer = await mcp(bearer, "tools/call", { name, arguments: args });
  expect(answer.status).toBe(200);
  const body = await answer.text();
  // A JSON answer, or a stream of server-sent events with one message.
  const json =
    body
      .split("\n")
      .find((line) => line.startsWith("data: "))
      ?.slice("data: ".length) ?? body;
  const result: unknown = Reflect.get(Object(JSON.parse(json)), "result");
  const content: unknown = Reflect.get(Object(result), "content");
  const text = Array.isArray(content) ? String(Reflect.get(Object(content[0]), "text")) : "";
  return { text, refused: Reflect.get(Object(result), "isError") === true };
}

/** The git URL, write token and clone command that the tool `remote` gives for `repository`. The
 * URL is plain, and the token is in the Authorization header of the command. */
export async function remoteGit(
  bearer: string,
  repository: string,
): Promise<{ url: string; token: string; command: string }> {
  const { text, refused } = await tool(bearer, "remote", { repository });
  expect(refused, text).toBe(false);
  const url = new RegExp(`${APP}/git/${repository}\\.git`).exec(text)?.[0];
  if (url == null) throw new Error(`the tool remote gave no git URL: ${text}`);
  const command = /^git clone -c .+$/m.exec(text)?.[0];
  if (command == null) throw new Error(`the tool remote gave no clone command: ${text}`);
  const writeToken = /Authorization: Bearer ([^"]+)"/.exec(command)?.[1];
  if (writeToken == null) throw new Error(`the clone command of remote has no write token: ${text}`);
  expect(url).not.toContain("@");
  expect(url).not.toContain(writeToken);
  expect(command).toContain(`http.${APP}/git/.extraHeader="Authorization: Bearer ${writeToken}"`);
  return { url, token: writeToken, command };
}

/** The environment of `git` in `cwd`, with no config of this machine or of a person: the
 * clone command of `remote` sets the user.name and user.email of each clone. */
function gitEnv() {
  return {
    ...process.env,
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_TERMINAL_PROMPT: "0",
  };
}

/** `git` in `cwd`, with no config of this machine: its exit code and its output. */
export function git(cwd: string, ...args: string[]): { status: number | null | undefined; output: string } {
  const done = spawnSync("git", args, { cwd, env: gitEnv(), encoding: "utf8", timeout: 60_000 });
  return { status: done.status, output: done.stdout + done.stderr };
}

/** `git` that must succeed: its standard output, trimmed. */
export function gitOk(cwd: string, ...args: string[]): string {
  const { status, output } = git(cwd, ...args);
  expect(status, `git ${args.join(" ")}\n${output}`).toBe(0);
  return output.trim();
}

/** A shell script that runs a command the tool `remote` gave, in `cwd`. */
function gitShell(cwd: string, script: string): { status: number | null | undefined; output: string } {
  const done = spawnSync("sh", ["-c", script], { cwd, env: gitEnv(), encoding: "utf8", timeout: 60_000 });
  return { status: done.status, output: done.stdout + done.stderr };
}

/** A shell script that runs a git command: its standard output, trimmed. */
export function gitShellOk(cwd: string, script: string): string {
  const { status, output } = gitShell(cwd, script);
  expect(status, `${script}\n${output}`).toBe(0);
  return output.trim();
}
