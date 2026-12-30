// What the tests of aula-cloud (tests/cloud.spec.ts, tests/cloud-sign-in.spec.ts,
// tests/cloud-conformance.spec.ts, tests/cloud-lock.spec.ts) use: a real Keycloak in
// Docker (the realm of keycloak/), an install of the two Docker images of aula-cloud, a fake of aula's
// CDN, a fake npm registry that has the packed aula and its program,
// the sign-in of an MCP client at the OAuth server of the app, and the calls of the MCP server and of git.
//
// The images are those of crates/aula-cloud-bff and crates/aula-cloud-git-build (`pnpm build:cloud-images`), with
// a config file for each one, and two volumes. The database is in the Postgres of compose.yaml, and the bucket in the S3 server, which run before the
// tests: `docker compose up --detach --wait postgres s3`. The speech server of the voices is the image of
// https://github.com/lucasavila00/kokoro-native-en.
//
// The ports are fixed: the realm has the redirect URI of the app, and
// the frontend server serves the app at http://localhost:8787, and reaches the git + build server at the port 8080. So the cloud project of
// playwright.config.ts runs one test at a time, in one worker: the fixture `cloud`
// starts Keycloak one time.
import { execFileSync, spawn, spawnSync, type SpawnOptions } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { copyFile, cp, mkdir, mkdtempDisposable, readFile, rename, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { findPackageJSON } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import process from "node:process";
import * as consumers from "node:stream/consumers";
import { fileURLToPath } from "node:url";

import { type BrowserContext, expect, test as base } from "@playwright/test";

import { HOSTED_LIST } from "aula-engine/built-files";
import { ASSET_CACHE } from "aula-engine/test";
import { AULA } from "@beff/aula-cli/test/program";
import { HOSTED_ORIGIN } from "aula-engine/site";

export const ROOT = fileURLToPath(new URL("../..", import.meta.url));

/** The version of aula of this checkout: all its packages and aula-cloud are on it. */
export const { version: VERSION }: { version: string } = JSON.parse(
  readFileSync(findPackageJSON("@beff/aula", import.meta.url) ?? "", "utf8"),
);
const REALMS = fileURLToPath(new URL("keycloak", import.meta.url));
const KEYCLOAK = "http://127.0.0.1:8082";
export const ISSUER = `${KEYCLOAK}/realms/aula`;
/** The app of the install. */
export const APP = "http://localhost:8787";
/** The organization of the install. */
export const ORG = `${APP}/acme`;
/** The git + build server of the install. */
export const GIT_BUILD = "http://127.0.0.1:8080";

/** The image of a service of compose.yaml, with its digest. */
function imageOf(service: "keycloak" | "kokoro-native-en"): string {
  const { services }: { services: Record<typeof service, { image: string }> } = JSON.parse(
    execFileSync("docker", ["compose", "--file", join(ROOT, "compose.yaml"), "config", "--format", "json"], {
      encoding: "utf8",
    }),
  );
  return services[service].image;
}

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
    "127.0.0.1:8082:8080",
    "-v",
    `${REALMS}:/opt/keycloak/data/import:ro`,
  ];
  // The admin user of the tests uses the admin REST API to revoke the client's offline tokens:
  // the sign-in asks for offline_access, whose tokens survive a browser sign-out.
  const admin = ["-e", "KC_BOOTSTRAP_ADMIN_USERNAME=admin", "-e", "KC_BOOTSTRAP_ADMIN_PASSWORD=admin"];
  return started(
    "docker",
    [...args, ...admin, imageOf("keycloak"), "start-dev", "--import-realm"],
    {},
    "Listening on:",
    () => execFileSync("docker", ["rm", "-f", name], { stdio: "ignore" }),
  );
}

/** The two servers of the tests while they run. */
interface Running extends AsyncDisposable {
  /** All its output so far. */
  readonly log: () => string;
}

/** A sentence that the server asked the speech server to speak. */
interface SpeechCall {
  /** The id of the voice. */
  readonly voice: string;
  readonly text: string;
}

/** A word that the speech server of the tests refuses. */
const UNSPOKEN = /xyzzy/i;
/** A word that the speech server of the tests never speaks: the build waits for it until a person stops the run. */
const HELD = /plugh/i;

/** `server`, whose output goes to the file `log` of the test's results when it stops. */
const logged = (server: Running, log: string): Running => ({
  log: server.log,
  [Symbol.asyncDispose]: async () => {
    await server[Symbol.asyncDispose]();
    await writeFile(test.info().outputPath(log), server.log());
  },
});

/** The bucket and the database of an install. The keys and the tables are those of
 * docs/contracts/stored-data.md. */
interface LocalState {
  /** Whether the bucket has the object `key`. */
  hasObject(key: string): boolean;
  /** Puts `text` in the folder `folder` of the bucket, and gives the name of the object: the hash of its bytes. */
  keep(folder: string, text: string): string;
  /** The rows of `sql` (one statement). */
  rows(sql: string): Promise<Record<string, unknown>[]>;
  /** Runs `sql`. */
  run(sql: string): Promise<void>;
  /** The whole database as SQL. */
  dump(): string;
}

/** An install of the server. */
interface Install {
  readonly state: LocalState;
  /** Starts the two servers on the data of the install, with another `OIDC_CLIENT_SECRET` when `clientSecret` is one. */
  start(clientSecret?: string | null | undefined): Promise<Running>;
  /** Starts only the git + build server. */
  startGitBuild(): Promise<Running>;
  /** Ends the running git + build server with `SIGKILL`. */
  kill(): void;
  /** Deploys the two servers again, as version `to` of aula-cloud in place of `from`. They run. */
  deploy(from: string, to: string): Promise<void>;
}

const objectsOf = (rows: readonly unknown[]): Record<string, unknown>[] =>
  rows.flatMap((row) => (row != null && typeof row === "object" ? [Object.fromEntries(Object.entries(row))] : []));

/** The database and the bucket of the install. One test runs at a time, and each install starts with new ones. */
const DATABASE = "aula-cloud-web-tests";
const BUCKET = DATABASE;
/** The password of the Postgres and of the S3 server of compose.yaml. */
const DATABASE_PASSWORD = "the-password-of-the-tests";

/** The output of a program in the container of a service of compose.yaml. */
const inService = (service: string, ...command: string[]): string =>
  execFileSync("docker", ["compose", "--file", join(ROOT, "compose.yaml"), "exec", "-T", service, ...command], {
    encoding: "utf8",
    maxBuffer: 1 << 28,
  });

const postgres = (program: string, ...args: string[]): string =>
  inService("postgres", program, "--username", "aula", ...args);

const psql = (database: string, sql: string): string =>
  postgres("psql", "--no-psqlrc", "-v", "ON_ERROR_STOP=1", "-qAt", "--dbname", database, "--command", sql);

/** The state of an install of the image: its bucket and its database. */
function installState(): LocalState {
  return {
    // The S3 server keeps an object as a file.
    hasObject: (key) =>
      inService("s3", "sh", "-c", 'test -f "$0" && echo yes || echo no', `/data/${BUCKET}/${key}`).trim() === "yes",
    keep: (folder, text) => {
      const hash = createHash("sha256").update(text).digest("hex");
      const file = `/data/${BUCKET}/${folder}/${hash}`;
      inService("s3", "sh", "-c", 'mkdir -p "${0%/*}" && printf %s "$1" >"$0"', file, text);
      return hash;
    },
    rows: (sql) => {
      const rows: unknown[] = JSON.parse(
        psql(DATABASE, `SELECT COALESCE(json_agg(found), '[]') FROM (${sql}) AS found`),
      );
      return Promise.resolve(objectsOf(rows));
    },
    run: (sql) => {
      psql(DATABASE, sql);
      return Promise.resolve();
    },
    dump: () => postgres("pg_dump", DATABASE),
  };
}

/** An install of the two images in the folder `app`: their config files and the volumes. The
 * containers have the network of this machine: the issuer and the fakes are at 127.0.0.1, and Docker makes no
 * network interface (Chromium fails its requests with `ERR_NETWORK_CHANGED` when the interfaces change). They run as the
 * user of the tests, who then reads the volumes. */
export async function installImages(
  app: string,
  issuer: string,
  limits: InstallLimits,
  fakes: (Fakes & { readonly speech: string }) | null | undefined,
): Promise<Install> {
  const data = join(app, "data");
  const builds = join(app, "builds");
  for (const volume of [data, builds]) await mkdir(volume, { recursive: true });
  // The server makes the database again.
  psql("postgres", `DROP DATABASE IF EXISTS "${DATABASE}" WITH (FORCE)`);
  inService("s3", "sh", "-c", 'rm -rf "$0" && mkdir "$0"', `/data/${BUCKET}`);
  const {
    buildsPerPersonPerHour,
    gitTokensPerPersonPerHour,
    mcpToolCallsPerPersonPerHour,
    speechCallsPerPersonPerHour,
    speechDollarsPerPersonPerHour,
    speechDollarsPerPersonPerDay,
    speechDollarsPerPersonPerWeek,
    maxFileMegabytes,
    maxProjectMediaMegabytes,
    ...ofGitBuild
  } = limits;
  const databaseUrl = `postgres://aula@127.0.0.1:5432/${DATABASE}`;
  const bffConfig = {
    appUrl: APP,
    videoLanguage: "en",
    databaseUrl,
    s3: { endpointUrl: "http://127.0.0.1:7070", region: "us-east-1", bucketName: BUCKET },
    oidcIssuerUrl: issuer,
    oidcClientId: CLIENT_ID,
    // Keycloak gives alice's email in lower case: the server ignores the case.
    installAdmins: ["Alice@Example.com"],
    gitBuildUrl: GIT_BUILD,
    cdnUrl: fakes?.host.url ?? HOSTED_ORIGIN,
  };
  /** The settings of the install, and its organization. */
  const settings = `
    UPDATE settings SET builds_per_person_per_hour = ${String(buildsPerPersonPerHour)},
      git_tokens_per_person_per_hour = ${String(gitTokensPerPersonPerHour)},
      mcp_tool_calls_per_person_per_hour = ${String(mcpToolCallsPerPersonPerHour)},
      speech_calls_per_person_per_hour = ${String(speechCallsPerPersonPerHour)},
      speech_microdollars_per_person_per_hour = ${String(speechDollarsPerPersonPerHour * 1_000_000)},
      speech_microdollars_per_person_per_day = ${String(speechDollarsPerPersonPerDay * 1_000_000)},
      speech_microdollars_per_person_per_week = ${String(speechDollarsPerPersonPerWeek * 1_000_000)},
      max_file_megabytes = ${String(maxFileMegabytes)},
      max_project_media_megabytes = ${String(maxProjectMediaMegabytes)},
      can_auto_join = TRUE,
      agent_setups = ARRAY['claude', 'claudeTeam'];
    -- Alice owns the organization of the tests before her first sign-in. Each other person joins it as a writer.
    INSERT INTO orgs (id, name, auto_join) VALUES ('acme', 'Acme', 'writer');
    INSERT INTO org_addresses (address, org, main) VALUES ('acme', 'acme', TRUE);
    INSERT INTO people (id, email) VALUES ('alice', 'alice@example.com');
    INSERT INTO identities (issuer, subject, person) VALUES ('${issuer}', 'alice', 'alice');
    INSERT INTO members (org, person, role) VALUES ('acme', 'alice', 'owner')`;
  const gitBuildConfig = {
    databaseUrl,
    dataFolder: "/data",
    repositoriesFolderName: "repositories",
    buildsFolder: "/builds",
    cache: {
      speech: { maxGigabytes: 10, unusedDays: 90 },
      measured: { maxGigabytes: 0.5, unusedDays: 30 },
      check: { maxGigabytes: 0.5, unusedDays: 30 },
      draw: { maxGigabytes: 5, unusedDays: 30 },
      mix: { maxGigabytes: 5, unusedDays: 30 },
      render: { maxGigabytes: 5, unusedDays: 30 },
      sound: { maxGigabytes: 1, unusedDays: 30 },
      packages: { maxGigabytes: 1, unusedDays: 30 },
    },
    speechServers: fakes == null ? undefined : { kokoro: fakes.speech },
    limits: ofGitBuild,
    npmRegistryUrl: `${fakes?.npm.url ?? "https://registry.npmjs.org"}/`,
  };
  /** Writes the config file `name`: its volume. */
  const configVolume = async (name: string, config: object): Promise<string> => {
    await writeFile(join(app, name), JSON.stringify(config, null, 2));
    return `${join(app, name)}:/etc/aula-cloud/${name}:ro`;
  };
  const user = `${String(process.getuid?.())}:${String(process.getgid?.())}`;
  const secrets = {
    DATABASE_PASSWORD,
    AWS_ACCESS_KEY_ID: "aula",
    AWS_SECRET_ACCESS_KEY: DATABASE_PASSWORD,
  };
  /** Starts the image `name` with the environment and the volumes. */
  const server = (name: string, variables: Record<string, string>, volumes: readonly string[]) => {
    // `docker run` gives the container the signal that stops it.
    const options = ["--rm", "--network", "host", "--user", user];
    options.push(...Object.keys(variables).flatMap((variable) => ["-e", variable]));
    options.push(...volumes.flatMap((volume) => ["-v", volume]));
    const env = { ...process.env, ...variables };
    return started("docker", ["run", ...options, name], { env }, " is ready ", () => undefined);
  };
  const ofBff = {
    ...secrets,
    OIDC_CLIENT_SECRET: CLIENT_SECRET,
    TOKEN_SIGNING_SECRET,
  };
  const bffVolumes = [await configVolume("aula-cloud-bff.jsonc", bffConfig)];
  const gitBuildVolumes = [
    await configVolume("aula-cloud-git-build.jsonc", gitBuildConfig),
    `${data}:/data`,
    `${builds}:/builds`,
  ];
  const startBff = () => server("aula-cloud-bff", ofBff, bffVolumes);
  const startGitBuild = () => server("aula-cloud-git-build", secrets, gitBuildVolumes);
  let hasSettings = false;
  /** The two servers. When one does not start, the other one stops. The git + build server waits for the config of the
   * frontend server, so it is the second one. The first start of the frontend server makes the tables: the servers then
   * start with the settings of the test. */
  const servers = async (): Promise<Running> => {
    if (!hasSettings) {
      {
        await using _stopped = await startBff();
      }
      psql(DATABASE, settings);
      hasSettings = true;
    }
    await using stack = new AsyncDisposableStack();
    const front = stack.use(await startBff());
    const other = stack.use(await startGitBuild());
    const all = stack.move();
    return { log: () => front.log() + other.log(), [Symbol.asyncDispose]: () => all.disposeAsync() };
  };
  let running: Running | null | undefined;
  let before = "";
  return {
    state: installState(),
    start: async (clientSecret) => {
      ofBff.OIDC_CLIENT_SECRET = clientSecret ?? CLIENT_SECRET;
      running = await servers();
      return logged(
        {
          log: () => before + (running?.log() ?? ""),
          [Symbol.asyncDispose]: async () => running?.[Symbol.asyncDispose](),
        },
        "aula-cloud.log",
      );
    },
    startGitBuild,
    kill: () => {
      const containers = execFileSync("docker", ["ps", "--quiet", "--filter", `volume=${data}`], { encoding: "utf8" });
      execFileSync("docker", ["kill", containers.trim()], { stdio: "ignore" });
    },
    // The image of the new version of the frontend server: this one, with another version in the file that has it. The
    // git + build server has the same calls.
    deploy: async (from, to) => {
      const about = "/opt/aula-cloud/app.json";
      const cat = ["run", "--rm", "--network", "none", "--entrypoint", "cat", "aula-cloud-bff", about];
      const text = execFileSync("docker", cat, { encoding: "utf8" });
      const next = text.replace(`"version":"${from}"`, `"version":"${to}"`);
      if (next === text) throw new Error(`the image is not of aula-cloud ${from}`);
      await writeFile(join(app, "app.json"), next);
      bffVolumes.push(`${join(app, "app.json")}:${about}:ro`);
      await running?.[Symbol.asyncDispose]();
      before += running?.log() ?? "";
      running = await servers();
    },
  };
}

/** The streams of a media file: the codec and the type of each. `ffprobe` is that of the image. */
export const streamsOf = (file: string): readonly string[] => {
  const run = ["run", "--rm", "--network", "none", "--user", "0", "-v", `${file}:/film:ro`, "--entrypoint", "ffprobe"];
  const show = ["-v", "error", "-show_entries", "stream=codec_name,codec_type", "-of", "csv=p=0", "/film"];
  const streams = execFileSync("docker", [...run, "aula-cloud-git-build", ...show], { encoding: "utf8" });
  return streams.trim().split("\n");
};

/** The speech server of the voices: the image kokoro-native-en, behind a server that records each
 * sentence, refuses `UNSPOKEN` and does not answer `HELD`. Its files are in the asset cache. */
async function speechServer(): Promise<{
  url: string;
  calls: SpeechCall[];
  [Symbol.asyncDispose]: () => Promise<void>;
}> {
  const voices = join(ASSET_CACHE, "cdn");
  await mkdir(voices, { recursive: true });
  // The network and the user of this machine, as `installImages`.
  const user = `${String(process.getuid?.())}:${String(process.getgid?.())}`;
  const options = ["--rm", "--network", "host", "--user", user, "-v", `${voices}:/voices`];
  const kokoro = await started(
    "docker",
    ["run", ...options, imageOf("kokoro-native-en"), "127.0.0.1:0", "/voices"],
    {},
    "listening on ",
    () => undefined,
  );
  const origin = /listening on (\S+)/.exec(kokoro.output)?.[1] ?? "";
  const calls: SpeechCall[] = [];
  const speak = async (request: IncomingMessage, response: ServerResponse) => {
    const body = await consumers.text(request);
    if (request.method === "POST") {
      const call: SpeechCall = JSON.parse(body);
      calls.push(call);
      if (UNSPOKEN.test(call.text)) {
        response.writeHead(422).end("a word that the test refuses");
        return;
      }
      if (HELD.test(call.text)) return;
    }
    const answer = await fetch(`${origin}${request.url ?? ""}`, {
      method: request.method ?? "GET",
      headers: { "Content-Type": request.headers["content-type"] ?? "" },
      body: request.method === "POST" ? body : null,
    });
    const cost = answer.headers.get("speech-cost-dollars");
    response.writeHead(answer.status, {
      "Content-Type": answer.headers.get("content-type") ?? "text/plain",
      ...(cost == null ? {} : { "Speech-Cost-Dollars": cost }),
    });
    response.end(Buffer.from(await answer.arrayBuffer()));
  };
  const server = createServer((request, response) => void speak(request, response));
  const { url, [Symbol.asyncDispose]: close } = await listening(server);
  return {
    url,
    calls,
    [Symbol.asyncDispose]: async () => {
      await close();
      await kokoro[Symbol.asyncDispose]();
    },
  };
}

/** A fake aula host of the cloud tests (in place of aula's host): it serves each hosted file
 * (`/aula-cdn/<key>`) that the asset cache has, other bytes for a path of `corrupt`, and 404 for
 * another path. It records each path that the server asks for. */
export interface FakeHost {
  readonly url: string;
  /** The paths requested, in order. */
  readonly requests: string[];
  /** The paths that get other bytes than the asset cache has. */
  readonly corrupt: Set<string>;
}

/** Starts the fake aula host at a free port of `address`. */
export async function fakeHost(
  address?: string | null | undefined,
): Promise<{ host: FakeHost; [Symbol.asyncDispose]: () => Promise<void> }> {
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
  const { url, [Symbol.asyncDispose]: close } = await listening(server, address);
  return { host: { url, requests, corrupt }, [Symbol.asyncDispose]: close };
}

/** Starts `server` at a free port, and gives its URL. Only this computer reaches it, when `address` is not another one. */
export async function listening(
  server: Server,
  address?: string | null | undefined,
): Promise<{ url: string; [Symbol.asyncDispose]: () => Promise<void> }> {
  await new Promise<void>((resolve) => server.listen(0, address ?? "127.0.0.1", resolve));
  const at = server.address();
  if (at == null || typeof at === "string") throw new Error("a server of the tests has no port");
  return {
    url: `http://127.0.0.1:${String(at.port)}`,
    [Symbol.asyncDispose]: async () => {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

/** npm's registry of the cloud tests: it has only the published versions of the packed aula, CLI and program of
 * this checkout and of the kit of the videos. A request for another package goes on to npm. */
export interface FakeNpm {
  readonly url: string;
  /** The paths requested, in order. */
  readonly requests: string[];
  /** Publishes the package of the archive `tgz`, as `version` when it has another one in its package.json.
   * With `other`, the registry gives these bytes in place of the archive. Gives its package.json. */
  publish(tgz: string, version?: string | null | undefined, other?: string | null | undefined): Promise<object>;
}

const NPM = "https://registry.npmjs.org";

/** Starts the fake npm registry at a free port of `address`. */
export async function fakeNpm(
  address?: string | null | undefined,
): Promise<{ npm: FakeNpm; [Symbol.asyncDispose]: () => Promise<void> }> {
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
    if (versions != null) {
      const [latest] = Object.keys(versions);
      response.end(JSON.stringify({ name: path.slice(1), "dist-tags": { latest }, versions }));
      return;
    }
    void fetch(`${NPM}${request.url ?? ""}`, { headers: { accept: request.headers.accept ?? "*/*" } }).then(
      async (answer) => {
        const bytes = Buffer.from(await answer.arrayBuffer());
        response.writeHead(answer.status, { "Content-Type": answer.headers.get("content-type") ?? "text/plain" });
        response.end(bytes);
      },
    );
  });
  const { url, [Symbol.asyncDispose]: close } = await listening(server, address);
  const publish = async (
    tgz: string,
    as?: string | null | undefined,
    other?: string | null | undefined,
  ): Promise<object> => {
    const manifest: unknown = JSON.parse(
      execFileSync("tar", ["-xOzf", tgz, "package/package.json"], { encoding: "utf8" }),
    );
    const bytes = await readFile(tgz);
    const name = String(Reflect.get(Object(manifest), "name"));
    const version = as ?? String(Reflect.get(Object(manifest), "version"));
    const archive = `/${name}/-/${name.split("/").at(-1) ?? ""}-${version}.tgz`;
    const integrity = `sha512-${createHash("sha512").update(bytes).digest("base64")}`;
    const answer = { ...Object(manifest), version, dist: { tarball: `${NPM}${archive}`, integrity } };
    published.set(archive, other ?? bytes);
    published.set(`/${name}/${version}`, JSON.stringify(answer));
    packages.set(name, { ...packages.get(name), [version]: answer });
    return Object(manifest);
  };
  return { npm: { url, requests, publish }, [Symbol.asyncDispose]: close };
}

/** A version of aula whose program npm gives with other bytes than its integrity says. */
export const BAD_PROGRAM = "99.0.1";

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

/** Packs the published package (built) whose package.json is `own` into `out`, as `pnpm pack` does: the
 * published manifest (package.publish.json, that its build wrote, or else package.json), its files
 * and the repository's LICENSE. The prepack of a package would swap the package.json of the
 * workspace for a moment, and a test next to this one would then load the package from its dist/. */
async function packPublished(own: string, folder: string, out: string): Promise<void> {
  const from = dirname(own);
  const publish = join(from, "package.publish.json");
  const manifest = await readFile(existsSync(publish) ? publish : own, "utf8");
  const files: unknown = Reflect.get(Object(JSON.parse(manifest)), "files");
  if (!Array.isArray(files)) throw new Error(`the package.publish.json of ${from} has no files`);
  await packCopy(from, files.map(String), manifest, folder, out);
}

/** The systems of the aula program, as npm names them. aula-cloud uses the first one. */
const SYSTEMS = ["linux-x64", "linux-arm64", "darwin-arm64"] as const;

/** Packs the package of the aula program for `system` into `folder`. Only that of Linux x64 has the program of this
 * checkout: the tests need the others only for the lock files. */
async function packProgram(system: (typeof SYSTEMS)[number], folder: string): Promise<string> {
  await using stage = await mkdtempDisposable(join(folder, "program-"));
  await mkdir(join(stage.path, "package"));
  const [os, cpu] = system.split("-");
  const manifest = { name: `@beff/aula-cli-${system}`, version: VERSION, os: [os], cpu: [cpu] };
  await writeFile(join(stage.path, "package/package.json"), JSON.stringify(manifest));
  if (system === "linux-x64") {
    await copyFile(AULA, join(stage.path, "package/aula"));
    await cp(join(AULA, "../typescript"), join(stage.path, "package/typescript"), { recursive: true });
  }
  const out = join(folder, `aula-cli-${system}.tgz`);
  await runAsync("tar", ["-czf", out, "package"], stage.path);
  return out;
}

/** Builds and packs @beff/aula and @beff/aula-cli into `folder`, and the packages of the program. No step changes a package.json of
 * the workspace: the other groups run next to the cloud tests. */
export async function packPackages(folder: string): Promise<Packages> {
  const aula = join(folder, "aula.tgz");
  const cli = join(folder, "aula-cli.tgz");
  await Promise.all([
    runAsync("pnpm", ["--filter", "@beff/aula", "build"], ROOT),
    runAsync("pnpm", ["--filter", "@beff/aula-cli", "build"], ROOT),
  ]);
  const [programs] = await Promise.all([
    Promise.all(SYSTEMS.map((system) => packProgram(system, folder))),
    packPublished(findPackageJSON("@beff/aula", import.meta.url) ?? "", folder, aula),
    packPublished(findPackageJSON("@beff/aula-cli", import.meta.url) ?? "", folder, cli),
  ]);
  return { aula, cli, programs };
}

/** The servers of the tests in place of aula's host and npm's registry. */
interface Fakes {
  readonly host: FakeHost;
  readonly npm: FakeNpm;
}

/** The archives of the packages of aula. */
interface Packages {
  readonly aula: string;
  readonly cli: string;
  /** The package of the program for each system. The first one is that of the server. */
  readonly programs: readonly string[];
}

/** What the tests of aula-cloud use. */
export interface Cloud extends Fakes {
  readonly issuer: Promise<{ output: string }>;
  /** Makes an install of the server in the folder `app`. */
  install(app: string, limits: InstallLimits): Promise<Install>;
  /** The sentences that the voices spoke so far. */
  readonly speechCalls: readonly SpeechCall[];
  /** Builds and packs what a repository in git installs: @beff/aula, @beff/aula-cli and its program. */
  packages(): Promise<Packages>;
  /** Packs @beff/aula-cli with only its package.json, with `version`. */
  otherCli(manifest: object, version: string): Promise<string>;
}

/** The test of aula-cloud, with the fixture `cloud` of its worker: the fake servers and
 * Keycloak. All stop when the worker stops. */
export const test = base.extend<object, { cloud: Cloud }>({
  cloud: [
    // Playwright needs the pattern: the fixture uses no other one.
    // oxlint-disable-next-line no-empty-pattern
    async ({}, use) => {
      await using folder = await mkdtempDisposable(join(tmpdir(), "aula-cloud-packed-"));
      const issuer = keycloak();
      await using _stopIssuer = { [Symbol.asyncDispose]: async () => (await issuer)[Symbol.asyncDispose]() };
      await using host = await fakeHost();
      await using npm = await fakeNpm();
      await using speech = await speechServer();
      const fakes: Fakes = { host: host.host, npm: npm.npm };
      await use({
        ...fakes,
        issuer,
        install: (app, limits) => installImages(app, ISSUER, limits, { ...fakes, speech: speech.url }),
        speechCalls: speech.calls,
        packages: () => packPackages(folder.path),
        otherCli: async (manifest, version) => {
          await using empty = await mkdtempDisposable(join(folder.path, "cli-"));
          const out = join(folder.path, `aula-cli-${createHash("sha256").update(version).digest("hex")}.tgz`);
          // Not npm: it does not pack a version that is not x.y.z.
          await mkdir(join(empty.path, "package"));
          const bare = {
            ...manifest,
            version,
            bin: {},
            dependencies: {},
            optionalDependencies: {},
            peerDependencies: {},
          };
          await writeFile(join(empty.path, "package/package.json"), JSON.stringify(bare));
          await runAsync("tar", ["-czf", out, "package"], empty.path);
          return out;
        },
      });
    },
    { scope: "worker", timeout: 300_000 },
  ],
});

/** The test client of the Keycloak of the tests. */
export const CLIENT_ID = "aula-cloud";

/** The secret of the test client of the Keycloak of the tests. */
const CLIENT_SECRET = "the client secret of the tests";

/** The secret of the install: it signs the card tokens of the app. */
export const TOKEN_SIGNING_SECRET = "the signing secret of the tests!";

/** The limits of an install: those of its settings, and `limits` of the config of the git + build server. */
interface InstallLimits {
  readonly buildsPerPersonPerHour: number;
  readonly buildsAtOnce: number;
  readonly maxMemoryGigabytes: number;
  readonly gitTokensPerPersonPerHour: number;
  readonly mcpToolCallsPerPersonPerHour: number;
  readonly speechCallsPerPersonPerHour: number;
  readonly speechDollarsPerPersonPerHour: number;
  readonly speechDollarsPerPersonPerDay: number;
  readonly speechDollarsPerPersonPerWeek: number;
  readonly speechRequestsAtOnce: number;
  readonly downloadDays: number;
  readonly maxProjectMediaMegabytes: number;
  readonly maxFileMegabytes: number;
}

/** The limits of an install of a test that builds nothing. */
export const LOW_LIMITS: InstallLimits = {
  buildsPerPersonPerHour: 1,
  buildsAtOnce: 1,
  maxMemoryGigabytes: 2,
  gitTokensPerPersonPerHour: 1,
  mcpToolCallsPerPersonPerHour: 1,
  speechCallsPerPersonPerHour: 1,
  speechDollarsPerPersonPerHour: 1,
  speechDollarsPerPersonPerDay: 1,
  speechDollarsPerPersonPerWeek: 1,
  speechRequestsAtOnce: 1,
  downloadDays: 1,
  maxProjectMediaMegabytes: 1,
  maxFileMegabytes: 1,
};

/** The SHA-256 of each file of aula's host, by its path (the rows of `aula-cdn/hosted.tsv`). */
const HOSTED_SHA256 = new Map(
  readFileSync(HOSTED_LIST, "utf8")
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
  const folder = join(ASSET_CACHE, "cdn", sha256);
  const [name] = existsSync(folder) ? readdirSync(folder) : [];
  return name == null ? null : join(folder, name);
}

/** The files of the voice aula/george and of its pronunciation, from the asset cache. */
export const findVoice = (): string[] =>
  [...HOSTED_SHA256.keys()]
    .filter((path) => /\/g2p_en-|\/aula-voice-george\//.test(path))
    .map(findHosted)
    .filter((file) => file != null);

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

/** The answer of /token of `app` to `grant`: its status, and the tokens or the error. */
export async function appToken(
  grant: Record<string, string>,
  app?: string | null | undefined,
): Promise<{ status: number; tokens: Tokens | null | undefined; error: string | null | undefined }> {
  const answer = await fetch(`${app ?? APP}/token`, {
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

/** Registers an MCP client with no secret (/register), and gives its ID. */
export async function registerClient(name: string, redirect: string, app?: string | null | undefined): Promise<string> {
  const registered = await fetch(`${app ?? APP}/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client_name: name,
      redirect_uris: [redirect],
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    }),
  });
  expect(registered.status).toBe(201);
  return String(Reflect.get(Object(await registered.json()), "client_id"));
}

/** A person at the sign-in page of Keycloak. */
export interface Person {
  readonly issuer: string;
  readonly user: string;
  readonly password: string;
}

const ALICE: Person = { issuer: ISSUER, user: "alice", password: "alice" };

/** The person opens `authorize` in `context`, allows the client `name` and signs in at Keycloak (as alice, with no `person`),
 * if they are not signed in. Gives the query that the browser takes back to `redirect`. */
export async function allowClient(
  context: BrowserContext,
  authorize: string,
  name: string,
  redirect: string,
  person?: Person | null | undefined,
): Promise<URLSearchParams> {
  const { issuer, user, password } = person ?? ALICE;
  const page = await context.newPage();
  await page.goto(authorize, { timeout: 60_000 });
  await expect(page.getByText(`Allow ${name} to use aula-cloud?`)).toBeVisible();
  await expect(page.getByText("An app on your computer")).toBeVisible();
  await page.getByRole("button", { name: "Allow" }).click();
  const back = (url: URL) => url.href.startsWith(`${redirect}?`);
  await page.waitForURL((url) => back(url) || url.href.startsWith(`${issuer}/protocol/openid-connect/auth`), {
    timeout: 60_000,
  });
  if (!back(new URL(page.url()))) {
    await page.locator("#username").fill(user);
    await page.locator("#password").fill(password);
    await page.locator("#kc-login").click();
    await page.waitForURL(back, { timeout: 60_000 });
  }
  const returned = new URL(page.url()).searchParams;
  await page.close();
  return returned;
}

/** An MCP client that signs in at the app as Claude Code does, with no client ID or port of its
 * own: it registers (/register), the person allows it and signs in at Keycloak in
 * `context` (a browser context of its own: the web app signs in in another), and the client takes
 * the tokens of the code (/token). */
export async function signIn(
  context: BrowserContext,
  app?: string | null | undefined,
  person?: Person | null | undefined,
): Promise<{ client: string } & Tokens> {
  await using callback = await callbackServer();
  const clientName = "the MCP client of the tests";
  const client = await registerClient(clientName, callback.url, app);
  const verifier = randomBytes(32).toString("base64url");
  const authorize = new URL(`${app ?? APP}/authorize`);
  for (const [name, value] of [
    ["response_type", "code"],
    ["client_id", client],
    ["redirect_uri", callback.url],
    ["code_challenge", createHash("sha256").update(verifier).digest("base64url")],
    ["code_challenge_method", "S256"],
    ["state", "the state of the client"],
    ["resource", `${app ?? APP}/mcp`],
  ] as const) {
    authorize.searchParams.set(name, value);
  }
  const returned = await allowClient(context, authorize.href, clientName, callback.url, person);
  expect(returned.get("state")).toBe("the state of the client");
  const { status, tokens } = await appToken(
    {
      grant_type: "authorization_code",
      code: returned.get("code") ?? "",
      redirect_uri: callback.url,
      client_id: client,
      code_verifier: verifier,
    },
    app,
  );
  expect(status).toBe(200);
  if (tokens == null) throw new Error("/token gave no tokens for the code");
  return { client, ...tokens };
}

/** The cookie `aula-session` of the web app for `context`, after its sign-in at the issuer as `user`. The password
 * of each test user is their name. */
export async function webSession(context: BrowserContext, user: "alice" | "bob"): Promise<string> {
  const page = await context.newPage();
  try {
    await page.goto(`${APP}/login?next=%2Facme`, { timeout: 60_000 });
    if (page.url().startsWith(`${ISSUER}/protocol/openid-connect/auth`)) {
      await page.locator("#username").fill(user);
      await page.locator("#password").fill(user);
      await page.locator("#kc-login").click();
    }
    await page.waitForURL(ORG, { timeout: 60_000 });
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

/** A call of the MCP server of `app`, with the token `bearer`. */
export const mcp = (
  bearer: string | null | undefined,
  method: string,
  params: object,
  app?: string | null | undefined,
) =>
  fetch(`${app ?? APP}/mcp`, {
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
export async function tool(
  bearer: string,
  name: string,
  args: object,
  app?: string | null | undefined,
): Promise<{ text: string; refused: boolean }> {
  const answer = await mcp(bearer, "tools/call", { name, arguments: args }, app);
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

/** The git URL, write token and clone command that the tool `remote` gives for the project at `address`. The
 * URL is plain, and the token is in the Authorization header of the command. */
export async function remoteGit(
  bearer: string,
  address: string,
): Promise<{ url: string; token: string; command: string; text: string }> {
  const { text, refused } = await tool(bearer, "remote", { address: `acme/${address}` });
  expect(refused, text).toBe(false);
  const url = new RegExp(`${ORG}/git/${address}\\.git`).exec(text)?.[0];
  if (url == null) throw new Error(`the tool remote gave no git URL: ${text}`);
  const command = /^git clone -c .+$/m.exec(text)?.[0];
  if (command == null) throw new Error(`the tool remote gave no clone command: ${text}`);
  const writeToken = /Authorization: Bearer ([^"]+)"/.exec(command)?.[1];
  if (writeToken == null) throw new Error(`the clone command of remote has no write token: ${text}`);
  expect(url).not.toContain("@");
  expect(url).not.toContain(writeToken);
  expect(command).toContain(`http.${ORG}/git/.extraHeader="Authorization: Bearer ${writeToken}"`);
  return { url, token: writeToken, command, text };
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
