import { spawnSync } from "node:child_process";
import { createHash, createHmac, randomBytes } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { cp, mkdir, mkdtempDisposable, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";

import { expect, type Locator } from "@playwright/test";
import { CDN_FOLDER, CONTRACT_AULA } from "aula-cloud-core";
import { faviconHref } from "aula-engine";

import {
  APP,
  endIssuerSession,
  install,
  ISSUER,
  type LocalState,
  localState,
  MEDIA,
  mcp,
  ROOT,
  run,
  findHosted,
  signIn,
  webSession,
  test,
  appToken,
  CLIENT_SECRET,
  wranglerDev,
} from "../cloud-setup.ts";
import { wrongHashes } from "../../aula-cli/test/fixtures/hashed-names.ts";
import { press } from "../controls.ts";
import { HOSTED_ORIGIN } from "../hosts.ts";
import { plays } from "../host-page.ts";
import { rpc, showInHost } from "../mcp-host.ts";
import { manifestUrl } from "../site-names.ts";
import { FIXTURES_SITE } from "../sites.ts";

// aula-cloud end to end, as a company runs it (../cloud-setup.ts): a copy of example/ of
// @beff/aula-cloud with the packed package, a local fake aula host that serves the hosted files
// of the asset cache, and `wrangler dev` with the local URLs (on this machine, with its Containers
// in Docker). The Worker starts with no player and no hosted file in R2: the first build gets
// each hosted file that its site names from the fake host one time, each build sends the player
// files that its `aula build` wrote, R2 keeps one copy of each file, and the site plays from R2.
// The app is the OAuth server of the MCP clients, and a real Keycloak (Docker, the
// realm of ../keycloak/) is its sign-in: a client registers, signs in, calls a tool, refreshes
// its token and calls again, and a refresh fails once the session at Keycloak ended.
// With no route to aula's host, the CLI of this checkout checks a repository whose
// aula.json has the app as its `cloud`, and downloads its hosted files from the app. Then real
// `git` pushes a repository of two videos of the fixtures (npm ci gets the packed aula and CLI
// from R2) to branches with the clone command of `remote`, whose token is in an Authorization
// header and not in the URL. Each push is built in a Container: the test plays a preview link
// of `list`, sees the errors of a broken commit and of a repository of another language, the
// requests that code in the Container can make, the card of `show` in a host of MCP Apps
// (../mcp-host.ts: Open plays the commit, Publish makes the first version), and `publish`: each
// publish adds one squash commit to main, a version whose message parses (ADR 31), with the draft
// and its reviewed base. Git only grows: the guard refuses a force push,
// a deletion, a push of more than one ref and a push to a taken draft branch. A second repository of one video, "onboarding", is
// built and published too. The web app signs in at Keycloak, creates a repository, lists the
// published videos of each repository, plays a video in a frame, shows a draft (a commit's pipelines,
// its build, its code diff, the links of its video and of the video of main), retries a build, publishes a
// draft (the History tab lists the version), closes a draft and archives a repository. The test
// keeps to the flow of the app: the Vitest tests of the Worker check the parts (the grant, the
// diff of two snapshots, the refusal of an old aula, the limit messages), the Storybook the pages,
// and the player tests the playback. Only in Chromium: the other browsers play the same player in
// player-package.spec.ts.

/** The source of aula's mark: the favicon of the app. */
const MARK = readFileSync(join(ROOT, "packages/aula-engine/src/mark.svg"), "utf8");

/** The version of aula of this checkout: the app is on it. */
const VERSION = String(
  Reflect.get(Object(JSON.parse(readFileSync(join(ROOT, "packages/aula/package.json"), "utf8"))), "version"),
);

/** Whether version `a` is older than `b` (`x.y.z`). */
const older = (a: string, b: string): boolean => a.localeCompare(b, "en", { numeric: true }) < 0;

/** The rows of the build contract (ADR 36): the first and the last released aula of each contract
 * (CONTRACT_AULA of aula-cloud-core), from npm, that are older than this checkout. The aula of
 * this checkout is the row "Current": the other builds of the test. */
const CONTRACT_ROWS = [
  ...new Set(Object.values(CONTRACT_AULA).flatMap((aula) => (aula == null ? [] : [aula.first, aula.last]))),
].filter((version) => older(version, VERSION));

/** The host data (`aula-host.json`, contract 1) of each site of the install, on both routes. */
const HOST_DATA = {
  contract: 1,
  app: APP,
  cdn: "/aula-cdn/",
  narration: {
    narrators: expect.arrayContaining([expect.objectContaining({ id: "cloud-aura2/pandora", name: "Pandora" })]),
    videos: expect.objectContaining({
      "two-columns": { narrator: "cloud-aura2/pandora", preNarrators: ["cloud-aura2/pandora"] },
    }),
    cueFolder: "aula-cue/",
  },
};

/** The draft of the repository "onboarding" that builds with the released aula `version`. */
const rowDraft = (version: string): string => `aula-${version}`;

/** The limits of the install of the long test: the test makes many builds and MCP calls. The step
 * of the limits fills D1 up to them, with no restart of `wrangler dev`. */
const HIGH_LIMITS = {
  buildsPerPersonPerHour: 1000,
  buildsAtOnce: 16,
  tokensPerPersonPerHour: 1000,
  toolCallsPerPersonPerHour: 1_000_000,
};

/** The CLI of this checkout. */
const CLI = join(ROOT, "packages/aula-cli/src/cli.ts");

/** The environment of a process with no route to aula's host, nor to any host but this
 * machine: Node's fetch sends every other request to a proxy that is not there. */
const OFFLINE = {
  ...process.env,
  NODE_USE_ENV_PROXY: "1",
  HTTP_PROXY: "http://127.0.0.1:9",
  HTTPS_PROXY: "http://127.0.0.1:9",
  NO_PROXY: "localhost,127.0.0.1",
};

/** What a build gave to Cloudflare AI: `DevAI` of `aula-cloud wrangler --dev` logs each call. */
interface AiCall {
  readonly model: string;
  readonly speaker: string | null | undefined;
  readonly text: string;
  readonly input: Readonly<Record<string, unknown>>;
}

/** A request of an action of the web app (`/actions/…` of `cloudApp`), with the origin, the
 * optional session cookie and the JSON body that it needs. */
const actionAs = (session: string | null | undefined, path: string, method: string, body?: object | null | undefined) =>
  fetch(`${APP}${path}`, {
    method,
    redirect: "manual",
    headers: {
      Origin: APP,
      ...(session == null ? {} : { Cookie: `aula-session=${session}` }),
      ...(body == null ? {} : { "Content-Type": "application/json" }),
    },
    ...(body == null ? {} : { body: JSON.stringify(body) }),
  });

/** The answer of the picture of a video at `path`, with the header `Cookie: <cookie>`. */
const readStill = (path: string, cookie: string) =>
  fetch(`${APP}${path}`, { redirect: "manual", headers: { Cookie: cookie } });

/** The HTML of a page of the web app, with the session cookie `session`. */
async function writerHtml(session: string, path: string): Promise<string> {
  const answer = await fetch(`${APP}${path}`, { headers: { Cookie: `aula-session=${session}` } });
  expect(answer.status, path).toBe(200);
  return await answer.text();
}

/** A file of the media origin, as the nested frame of the card reads it: from an opaque origin,
 * with no cookie. It must be 200 with CORS `*` and set no cookie. */
async function openFile(url: string): Promise<Response> {
  const answer = await fetch(url, { headers: { Origin: "null" } });
  expect(answer.status, url).toBe(200);
  expect(answer.headers.get("access-control-allow-origin"), url).toBe("*");
  expect(answer.headers.get("cross-origin-resource-policy"), url).toBe("cross-origin");
  expect(answer.headers.get("set-cookie"), url).toBeNull();
  return answer;
}

/** Checks each file of the site at `root`, read with `init`: its name has the hash of its content, or
 * it is a page or `llms.txt`, and its `Cache-Control` is the one of its name (ADR 44). */
async function servedNames(root: string, init: RequestInit): Promise<void> {
  const caches: Record<string, string | null | undefined> = {};
  const read = async (file: string): Promise<Buffer> => {
    const answer = await fetch(`${root}${file}`, init);
    expect(answer.status, file).toBe(200);
    caches[file] = answer.headers.get("cache-control");
    return Buffer.from(await answer.arrayBuffer());
  };
  const list = /"list":"([^"]+)"/.exec((await read("")).toString("utf8"))?.[1] ?? "";
  const { right }: SiteListRight = JSON.parse((await read(list)).toString("utf8"));
  for (const page of right.paths.videos.flatMap((video) => video.views)) await read(page.href);
  const files = new Map<string, Buffer>();
  for (const file of [list, ...right.files]) {
    const bytes = await read(file);
    if (!/(^|\/)(index\.html|llms\.txt)$/.test(file)) files.set(file, bytes);
  }
  expect(files.size).toBeGreaterThan(40);
  expect(await wrongHashes(files)).toEqual([]);
  expect(caches).toEqual(
    Object.fromEntries(
      Object.keys(caches).map((file) => {
        if (!files.has(file)) return [file, "no-cache"];
        return [file, `${file.startsWith("aula-npm/") ? "public" : "private"}, max-age=31536000, immutable`];
      }),
    ),
  );
}

/** The part of a site list that `servedNames` reads. */
interface SiteListRight {
  right: { files: string[]; paths: { videos: { views: { href: string }[] }[] } };
}

/** A token of `claims`, signed as the app signs one (token.ts of aula-cloud-worker). */
function signedToken(claims: object): string {
  const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
  return `${payload}.${createHmac("sha256", CLIENT_SECRET).update(payload).digest("base64url")}`;
}

/** The published link of a video of the repository of the test. */
const published = (video: string) => `${APP}/r/finance/${video}/`;

/** The constant of the Inertia version `semver` in the bundled worker.js of @beff/aula-cloud
 * (cloudVersion of aula-cloud-worker's inertia.ts). */
const versionInWorker = (semver: string): string => `var cloudVersion = () => ${JSON.stringify(semver)};`;

/** The Inertia page data in the HTML of `link` (the first load of a browser), with `session`. */
async function pageDataOf(link: string, session: string): Promise<{ version: string; props: unknown }> {
  const answer = await fetch(link, { headers: { Cookie: `aula-session=${session}` } });
  expect(answer.status, link).toBe(200);
  const json = /<script data-page="app" type="application\/json">(.*?)<\/script>/s.exec(await answer.text())?.[1];
  if (json == null) throw new Error(`the page ${link} has no page data`);
  const data: unknown = JSON.parse(json);
  return { version: String(Reflect.get(Object(data), "version")), props: Reflect.get(Object(data), "props") };
}

/** The frame URL of the video page at `link`, from its page data, with `session`. */
async function frameUrlOf(link: string, session: string): Promise<string> {
  const frame = Reflect.get(Object((await pageDataOf(link, session)).props), "frame");
  if (typeof frame !== "string") throw new Error(`the page ${link} has no frame URL`);
  return frame;
}

/** The title of a published video, from its bundle, with the signed-in `session`. */
async function title(video: string, session: string): Promise<string> {
  const frame = await frameUrlOf(published(video), session);
  const moved = await fetch(frame, { redirect: "manual" });
  expect(moved.status).toBe(302);
  const media = /^aula-media=([^;]+)/.exec(moved.headers.get("set-cookie") ?? "")?.[1] ?? "";
  expect(media).not.toBe("");
  const get = async (url: string): Promise<string> =>
    await (await fetch(url, { headers: { Cookie: `aula-media=${media}` } })).text();
  const manifest: unknown = JSON.parse(await get(await manifestUrl(frame.replace(/\?.*$/, ""), get)));
  return String(Reflect.get(Object(manifest), "title"));
}

/** The files of the repository in git, in the work tree of a clone. */
const COLUMNS = "two-columns/index.ts";
const SHORT = "two-columns-short/index.ts";
const CHAPTER = "two-columns/a-bank-in-two-columns.ts";

/** Code of a video that posts a call of the tool publish to `parent`, `parent.parent` and `top`. */
const INTRUDER = `const intruder: Record<string, { postMessage?: (message: unknown, origin: string) => void; parent?: { postMessage?: (message: unknown, origin: string) => void } } | undefined> = Object(globalThis);
const publishCall = { jsonrpc: "2.0", id: 404, method: "tools/call", params: { name: "publish", arguments: { repository: "finance", draft: "carol/columns", commit: "HEAD" } } };
for (const target of [intruder["parent"], intruder["parent"]?.parent, intruder["top"]]) target?.postMessage?.(publishCall, "*");
`;

/** The entry of the repository "finance": a series of two videos. */
const FINANCE = [
  'import { AulaSeries } from "@beff/aula";',
  'import twoColumns from "./two-columns/index.ts";',
  'import twoColumnsShort from "./two-columns-short/index.ts";',
  "",
  'export default AulaSeries({ id: "finance", title: "Finance", description: "Two videos.", videos: [twoColumns, twoColumnsShort] });',
  "",
].join("\n");

/** The entry of the repository "onboarding": one video, two-columns-short with another title. */
const ONBOARDING = 'import video from "./two-columns-short/index.ts";\n\nexport default video;\n';

/** The packed aula and CLI of this checkout (no version of them is on npm), put into the local R2 of
 * the install as CDN files (`cdn/<key>`): the Worker serves them to the Container at `<origin>/aula-cdn/<key>`,
 * as it serves npm's registry. Gives the path and the URL of each. */
async function hostPacked(local: LocalState, origin: string, packed: { aula: string; cli: string }) {
  const hosted: Record<string, { path: string; url: string }> = {};
  for (const [name, path] of [
    ["aula", packed.aula],
    ["aula-cli", packed.cli],
  ] as const) {
    const bytes = await readFile(path);
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const key = `npm/${name}-${sha256.slice(0, 8)}.tgz`;
    await local.r2Put(`cdn/${key}`, bytes);
    hosted[name] = { path, url: `${origin}/${CDN_FOLDER}${key}` };
  }
  return hosted;
}

/** The key of a CDN file at its URL `<origin>/aula-cdn/<key>`. */
function keyOfHostedUrl(url: string): string {
  const pathname = new URL(url).pathname;
  const prefix = `/${CDN_FOLDER}`;
  if (!pathname.startsWith(prefix)) throw new Error(`${url} is not a CDN file`);
  return pathname.slice(prefix.length);
}

/** The pin of aula-voice's weight file of the site of the fixtures (its page data). */
function weightsOfFixtures(): { url: string; sha256: string; name: string } {
  const html = readFileSync(join(FIXTURES_SITE, "index.html"), "utf8");
  const data: unknown = JSON.parse(
    /<script id="aula-page" type="application\/json">(.*?)<\/script>/.exec(html)?.[1] ?? "{}",
  );
  const weights: unknown = Reflect.get(Object(data), "weights");
  const field = (key: string) => String(Reflect.get(Object(weights), key));
  return { url: `${field("host")}${field("name")}`, sha256: field("sha256"), name: field("name") };
}

/** The CDN keys of the hosted files of the site of the fixtures: the
 * test repositories name the same files (two of its videos, with `phonon/maeve`). */
function hostedOfFixtures(): string[] {
  const list = fixtureSiteList();
  const paths: unknown = Reflect.get(Object(Reflect.get(Object(list), "right")), "paths");
  const hosted: unknown = Reflect.get(Object(paths), "hosted");
  return (Array.isArray(hosted) ? hosted : []).map((file: unknown) => String(Reflect.get(Object(file), "key")));
}

/** The site list of the fixtures site. */
function fixtureSiteList(): unknown {
  const name = readdirSync(FIXTURES_SITE).find((file) => /^site-[0-9a-f]+\.json$/.test(file));
  if (name == null) throw new Error(`the site in ${FIXTURES_SITE} has no site list`);
  return JSON.parse(readFileSync(join(FIXTURES_SITE, name), "utf8"));
}

/** The path of each hosted file of the voice `id` on aula's host, as the fake host receives it. */
function hostedPathsOfVoice(id: string): string[] {
  const list = fixtureSiteList();
  const catalog: unknown = Reflect.get(Object(Reflect.get(Object(list), "right")), "catalog");
  const voices: unknown = Reflect.get(Object(catalog), "voices");
  const voice = (Array.isArray(voices) ? voices : []).find((one: unknown) => Reflect.get(Object(one), "id") === id);
  const files: unknown = Reflect.get(Object(voice), "files");
  return (Array.isArray(files) ? files : []).flatMap((file: unknown) => {
    const host: unknown = Reflect.get(Object(file), "host");
    const name: unknown = Reflect.get(Object(file), "name");
    return typeof host === "string" && typeof name === "string" ? [`${new URL(host).pathname}${name}`] : [];
  });
}

/** The player id of the URL of `watch`'s lite page (`/aula-npm/<id>/lite-<hash>.html`). */
const playerIdOf = (player: string): string =>
  new RegExp(`^${MEDIA}/aula-npm/([0-9a-f]{64})/lite-[0-9a-f]{8}\\.html$`).exec(player)?.[1] ?? "";

/** The aula and CLI of a test repository: a version on npm, or the packed ones of this checkout
 * at their hosted URLs (hostPacked). */
type RepositoryAula = string | Record<string, { path: string; url: string }>;

/** A repository `name` in `folder` of the videos of the fixtures two-columns and two-columns-short,
 * with the entry `entry`, the example kit, and its package-lock.json, whose aula and CLI are the
 * version `aula` of npm (its integrity in the lock file pins it), or the packed ones at their URLs:
 * what Claude pushes. Gives its folder. */
async function testRepository(folder: string, aula: RepositoryAula, name: string, entry: string): Promise<string> {
  const repository = join(folder, `${name}-repository`);
  const hosted = typeof aula === "string" ? {} : aula;
  // The lock file is made from a copy of the packed files, then names their URLs.
  await mkdir(join(repository, "vendor"), { recursive: true });
  for (const [file, { path }] of Object.entries(hosted)) await cp(path, join(repository, `vendor/${file}.tgz`));
  for (const video of ["two-columns", "two-columns-short"]) {
    await cp(join(ROOT, "fixtures", video), join(repository, video), { recursive: true });
  }
  const kit = join(ROOT, "examples/example-kit");
  for (const file of await readdir(kit)) {
    if (file.endsWith(".ts")) await cp(join(kit, file), join(repository, "example-kit", file));
  }
  await writeFile(
    join(repository, "example-kit/package.json"),
    JSON.stringify({ name: "example-kit", private: true, type: "module", exports: { ".": "./index.ts" } }),
  );
  // aula-cloud builds only a repository that sets cloud. The build Container routes the HTTPS
  // origin to the test CDN: it cannot reach the dev app on localhost.
  await writeFile(
    join(repository, "aula.json"),
    `{\n  "entry": "./index.ts",\n  "theme": "./theme.ts",\n  "language": "en",\n  "cloud": "${HOSTED_ORIGIN}",\n  "bundle": { "voices": ["phonon/maeve"] }\n}\n`,
  );
  await writeFile(
    join(repository, "theme.ts"),
    'const theme = {narration:{narrator:"cloud-aura2/pandora"}};\nexport default theme;\n',
  );
  await writeFile(join(repository, "index.ts"), entry);
  const manifest = {
    name,
    private: true,
    type: "module",
    dependencies: {
      "@beff/aula": typeof aula === "string" ? aula : "file:vendor/aula.tgz",
      "@beff/aula-cli": typeof aula === "string" ? aula : "file:vendor/aula-cli.tgz",
      "example-kit": "file:example-kit",
    },
  };
  await writeFile(join(repository, "package.json"), JSON.stringify(manifest, null, 2) + "\n");
  await writeFile(join(repository, ".gitignore"), "node_modules/\n");
  run("npm", ["install", "--package-lock-only", "--no-audit", "--no-fund"], repository);
  for (const file of ["package.json", "package-lock.json"]) {
    let text = await readFile(join(repository, file), "utf8");
    for (const [packed, { url }] of Object.entries(hosted)) text = text.replaceAll(`file:vendor/${packed}.tgz`, url);
    await writeFile(join(repository, file), text);
  }
  await rm(join(repository, "vendor"), { recursive: true });
  // A file of 2 MiB that does not compress: a push over 1 MiB.
  await writeFile(join(repository, "recording.bin"), randomBytes(2 * 1024 * 1024));
  return repository;
}

/** The postinstall script of the branch `npm-id`: it puts a wrapper in the place of
 * `node_modules/.bin/aula`. The wrapper runs aula, then writes another `npm.id` into the metadata
 * file. */
const NPM_ID_INSTALL = `const fs = require("node:fs");
const bin = "node_modules/.bin/aula";
const cli = fs.realpathSync(bin);
fs.rmSync(bin);
fs.writeFileSync(bin, "#!/bin/sh\\nnode " + JSON.stringify(cli) + ' "$@" || exit $?\\nnode npm-id-after.cjs\\n', { mode: 0o755 });
`;

/** What the wrapper of the branch `npm-id` runs after aula: `npm.id` of the metadata file becomes an
 * id that no player has. */
const NPM_ID_AFTER = `const fs = require("node:fs");
const metadata = JSON.parse(fs.readFileSync("aula-build.json", "utf8"));
metadata.npm.id = "${"0".repeat(64)}";
fs.writeFileSync("aula-build.json", JSON.stringify(metadata));
`;

/** The postinstall script of the branch `mute`: before `aula narrate`, its wrapper of
 * `node_modules/.bin/aula` asks the speech service for a sentence that the build does not have. */
const SPEECH_INSTALL = `const fs = require("node:fs");
const bin = "node_modules/.bin/aula";
const cli = fs.realpathSync(bin);
fs.rmSync(bin);
fs.writeFileSync(bin, '#!/bin/sh\\n[ "$1" = narrate ] && node speech-probe.cjs\\nexec node ' + JSON.stringify(cli) + ' "$@"\\n', { mode: 0o755 });
`;
const FREE_SPEECH = "Speak this sentence of no cue.";
const SPEECH_PROBE = `fetch("http://narration/speech?voice=cloud-aura2/pandora", { method: "POST", body: "${FREE_SPEECH}" })
  .then((answer) => console.log("another sentence: HTTP " + answer.status));
`;

/** The script that the branch `egress` runs in the Container (the preinstall script of npm ci):
 * one line for each request, with its status or `blocked`, then it fails the build. */
const probe = (hosted: string) => `const net = require("node:net");
const { createHash } = require("node:crypto");
const tcp = (host, port) =>
  new Promise((resolve) => {
    // A connection counts only when bytes come back: a proxy may accept it and send nothing.
    const socket = net.connect(port, host);
    socket.setTimeout(5000);
    socket.on("connect", () => socket.write("GET / HTTP/1.0\\r\\nHost: " + host + "\\r\\n\\r\\n"));
    socket.on("data", () => { socket.destroy(); resolve("open"); });
    socket.on("end", () => resolve("blocked"));
    socket.on("timeout", () => { socket.destroy(); resolve("blocked"); });
    socket.on("error", () => resolve("blocked"));
  });
async function http(method, url, hash) {
  try {
    const answer = await fetch(url, { method, signal: AbortSignal.timeout(10000), body: method === "GET" ? undefined : "x" });
    const bytes = Buffer.from(await answer.arrayBuffer());
    return String(answer.status) + (hash ? " " + createHash("sha256").update(bytes).digest("hex") : "");
  } catch {
    return "blocked";
  }
}
(async () => {
  // All the requests at the same time: a blocked one waits for its timeout.
  const lines = [];
  for (const [method, url, hash] of [
    ["GET", "https://example.com/"],
    ["GET", "http://example.com/"],
    ["GET", "http://1.1.1.1/"],
    ["GET", "https://1.1.1.1/"],
    ["GET", "https://registry.npmjs.org/left-pad"],
    ["PUT", "https://registry.npmjs.org/left-pad"],
    ["GET", "${HOSTED_ORIGIN}/"],
    ["GET", "${HOSTED_ORIGIN}/aula-cdn/aula-voice/models/aula-voice/aula-voice-${"0".repeat(8)}.avw"],
    ["GET", "${HOSTED_ORIGIN}/aula-voice/models/aula-voice/aula-voice-${"0".repeat(8)}.avw"],
    ["GET", ${JSON.stringify(hosted)}, true],
    ["POST", "http://source/finance.git/git-receive-pack"],
    ["POST", "http://narration/speech?voice=cloud-aura2/pandora"],
  ]) {
    lines.push(http(method, url, hash).then((result) => method + " " + url + " " + result));
  }
  for (const [host, port] of [["1.1.1.1", 80], ["github.com", 22]]) {
    lines.push(tcp(host, port).then((result) => "TCP " + host + ":" + String(port) + " " + result));
  }
  for (const line of await Promise.all(lines)) console.log(line);
  process.exit(1);
})();
`;

/** The answer of the tool `name`: its text, and whether it refused. */
async function tool(bearer: string, name: string, args: object): Promise<{ text: string; refused: boolean }> {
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
async function remoteGit(bearer: string, repository: string): Promise<{ url: string; token: string; command: string }> {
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
function git(cwd: string, ...args: string[]): { status: number | null | undefined; output: string } {
  const done = spawnSync("git", args, { cwd, env: gitEnv(), encoding: "utf8", timeout: 60_000 });
  return { status: done.status, output: done.stdout + done.stderr };
}

/** `git` that must succeed: its standard output, trimmed. */
function gitOk(cwd: string, ...args: string[]): string {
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
function gitShellOk(cwd: string, script: string): string {
  const { status, output } = gitShell(cwd, script);
  expect(status, `${script}\n${output}`).toBe(0);
  return output.trim();
}

/** The ref `ref` of the repository in `cwd`, as git lists it ("" when there is none). */
const refOf = (cwd: string, ref: string) => git(cwd, "ls-remote", "origin", ref).output.split("\t")[0] ?? "";
/** The commit of main of the repository in `cwd`, fetched: its parents and its message. */
const mainVersion = (cwd: string) => {
  gitOk(cwd, "fetch", "origin", "main");
  const [commit = "", ...parents] = gitOk(cwd, "rev-list", "--parents", "-n", "1", "FETCH_HEAD").split(" ");
  return { commit, parents, message: gitOk(cwd, "log", "-1", "--format=%B", "FETCH_HEAD") };
};
/** The tree of a commit of the repository in `cwd`. */
const tree = (cwd: string, commit: string) => gitOk(cwd, "rev-parse", `${commit}^{tree}`);

/** Why the guard refuses a push that does not keep the head of `draft`. */
const taken = (draft: string) =>
  `(the draft ${draft} has commits that this push does not have: merge them (git pull --no-rebase) and push again, or push to a new name, for example ${draft}-2)`;

/** A string for the shell, in single quotes. */
/** The WCAG contrast of white text on an sRGB colour. */
const linear = (v: number) => (v / 255 <= 0.040_45 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
const onWhite = ([r = 0, g = 0, b = 0]: number[]) =>
  1.05 / (0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b) + 0.05);

/** Kumo's emphasis `button` ends its gradient on the colour of `token`, and its white text is
 * 4.5:1 or more on the top and the bottom of the gradient, at rest and on hover (ADR 37). */
const expectWhiteText = async (button: Locator, token: string) => {
  const colours = () =>
    button.evaluate((element, name) => {
      // oxlint-disable-next-line unicorn/consistent-function-scoping -- the page runs this function, with only its own scope
      const rgb = (colour: string): number[] => {
        const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
        if (!canvas) throw new Error("no canvas");
        canvas.fillStyle = colour;
        canvas.fillRect(0, 0, 1, 1);
        return [...canvas.getImageData(0, 0, 1, 1).data].slice(0, 3);
      };
      const gradient = getComputedStyle(element.querySelector('[aria-hidden="true"]') ?? element);
      return {
        text: rgb(getComputedStyle(element).color),
        end: rgb(getComputedStyle(document.body).getPropertyValue(name)),
        stops: [
          rgb(gradient.getPropertyValue("--tw-gradient-from")),
          rgb(gradient.getPropertyValue("--tw-gradient-to")),
        ],
      };
    }, token);
  const rest = await colours();
  await button.hover();
  const hover = await colours();
  for (const { text, end, stops } of [rest, hover]) {
    expect(text).toEqual([255, 255, 255]);
    expect(stops[1]).toEqual(end);
    for (const stop of stops) expect(onWhite(stop)).toBeGreaterThanOrEqual(4.5);
  }
};

/** The name of the link of a video card on the home page: its place, its title and its chapters. */
const videoCard = (video: string) => new RegExp(`^\\d+\\. ${video} \\d+ chapters?$`);

const shellQuote = (value: string): string => `'${value.replaceAll("'", `'\\''`)}'`;

test("aula-cloud: builds give links that play, and git keeps a repository, with the tokens of the app", async ({
  browser,
  page,
  cloud,
}) => {
  // About 5 minutes in CI. The limit stops a hang with its trace and the name of its step, before
  // the `globalTimeout` of playwright.config.ts (8.5 minutes, with the fixture `cloud`).
  test.setTimeout(360_000);
  cloud.host.requests.length = 0;
  await using temp = await mkdtempDisposable(join(tmpdir(), "aula-cloud-e2e-"));
  // The packages at this checkout's version, packed (the fixture `cloud`): aula and its CLI for the
  // repositories in git (built while the app installs), the player and aula-cloud for the app.
  const { packed } = cloud;
  const aulaCli = packed.aulaCli();
  const app = join(temp.path, "videos-app");
  await install(app, packed.cloud, HIGH_LIMITS);
  await using local = await localState(app);
  const { url: hostedUrl, sha256: hostedSha256, name: hostedName } = weightsOfFixtures();
  const siteHosted = hostedOfFixtures();
  await test.step("the install starts with no hosted file in R2", async () => {
    expect(await local.r2Has(`cdn/${keyOfHostedUrl(hostedUrl)}`)).toBe(false);
    expect(cloud.host.requests).toEqual([]);
  });
  // `wrangler dev` starts while the test puts the packed aula and CLI in R2 and makes the
  // repositories.
  const devStart = wranglerDev(app, "wrangler-dev.log", cloud.host.url);
  await using _stopped = {
    [Symbol.asyncDispose]: async () => {
      await (await devStart)[Symbol.asyncDispose]();
    },
  };
  // The built pages load the voice weights and other hosted files from aula's host. Serve them
  // from the local fixture assets, so the browser never needs the external host.
  await page.context().route(`${HOSTED_ORIGIN}/**`, async (route) => {
    const path = new URL(route.request().url()).pathname;
    const file = findHosted(path);
    if (file == null) {
      await route.fulfill({
        status: 404,
        headers: { "Access-Control-Allow-Origin": "*", "Cross-Origin-Resource-Policy": "cross-origin" },
        body: "not found\n",
      });
      return;
    }
    await route.fulfill({
      status: 200,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Cross-Origin-Resource-Policy": "cross-origin",
        "Cache-Control": "public, max-age=31536000, immutable",
      },
      body: await readFile(file),
    });
  });
  const hosted = await hostPacked(local, new URL(hostedUrl).origin, await aulaCli);
  const source = await testRepository(temp.path, hosted, "finance", FINANCE);
  const onboardingSource = await testRepository(temp.path, hosted, "onboarding", ONBOARDING);
  const short = join(onboardingSource, SHORT);
  await writeFile(short, (await readFile(short, "utf8")).replace("say`Two Columns Short`", "say`Your First Week`"));

  const keycloakServer = await cloud.issuer;
  // Keycloak's own start time, for the log of CI.
  console.log(/Keycloak .* started in [\d.]+s/.exec(keycloakServer.output)?.[0]);
  const dev = await devStart;
  /** The players that the Worker stored so far: the id and the number of new blobs of each. */
  const storedPlayers = (): { player: string; blobs: number }[] =>
    dev
      .log()
      .split("\n")
      .filter((line) => line.includes('"message":"aula-cloud store player"'))
      .map((line) => {
        const logged: unknown = JSON.parse(line.slice(line.indexOf("{")));
        return {
          player: String(Reflect.get(Object(logged), "player")),
          blobs: Number(Reflect.get(Object(logged), "blobs")),
        };
      });
  /** How many times the Worker asked the fake host for `path`. */
  const asked = (path: string): number => cloud.host.requests.filter((one) => one === path).length;
  /** How many Containers the builds of `commit` started. */
  const containerStarts = (commit: string): number =>
    dev
      .log()
      .split("\n")
      .filter((line) => line.includes(`"commit":"${commit}","step":"Container start"`)).length;
  /** The calls that the builds gave to Cloudflare AI so far: `DevAI` of `aula-cloud wrangler --dev`
   * logs each call. */
  const aiCalls = (): AiCall[] =>
    dev
      .log()
      .split("\n")
      .filter((line) => line.includes('"message":"aula-cloud dev AI call"'))
      .map((line) => {
        const logged: unknown = JSON.parse(line.slice(line.indexOf("{")));
        const field = (name: string): unknown => Reflect.get(Object(logged), name);
        const speaker = field("speaker");
        const input = field("input");
        return {
          model: String(field("model")),
          speaker: typeof speaker === "string" ? speaker : null,
          text: String(field("text")),
          input: input != null && typeof input === "object" ? Object.fromEntries(Object.entries(input)) : {},
        };
      });

  await test.step("the discovery names the app as the authorization server of /mcp", async () => {
    const resource = await fetch(`${APP}/.well-known/oauth-protected-resource/mcp`);
    expect(resource.status).toBe(200);
    expect(await resource.json()).toMatchObject({ resource: `${APP}/mcp`, authorization_servers: [APP] });
    const server = await fetch(`${APP}/.well-known/oauth-authorization-server`);
    expect(server.status).toBe(200);
    expect(await server.json()).toMatchObject({
      issuer: APP,
      authorization_endpoint: `${APP}/authorize`,
      token_endpoint: `${APP}/token`,
      registration_endpoint: `${APP}/register`,
    });
  });

  await test.step("/signed-out answers with no session, and does not send the browser to the issuer", async () => {
    // The page after Sign out at an issuer with no end_session_endpoint (test/session.test.ts of
    // the Worker): a redirect to the sign-in would sign the browser in again at once.
    const answer = await fetch(`${APP}/signed-out`, { redirect: "manual" });
    expect(answer.status).toBe(200);
    expect(await answer.text()).toContain("You signed out of aula-cloud");
  });

  await test.step("the MCP server refuses each tool with no token", async () => {
    const calls: [string, object][] = [
      ["list", {}],
      ["remote", { repository: "finance" }],
      ["publish", { base: "none", repository: "finance", draft: "maria/two-columns", commit: "0".repeat(40) }],
      ["retry", { pipeline: `finance@${"0".repeat(40)}/build/1` }],
    ];
    for (const [name, args] of calls) {
      expect((await mcp(null, "tools/call", { name, arguments: args })).status, name).toBe(401);
    }
  });

  await test.step("the MCP server refuses a call with no token or a wrong token", async () => {
    for (const [what, bearer] of Object.entries({ none: null, "not a token": "abc" })) {
      const answer = await mcp(bearer, "tools/call", { name: "list", arguments: {} });
      expect(answer.status, what).toBe(401);
      expect(answer.headers.get("www-authenticate"), what).toContain(
        `resource_metadata="${APP}/.well-known/oauth-protected-resource/mcp"`,
      );
    }
  });

  // An MCP client of its own browser context: the web app signs in later in `page`.
  const clientBrowser = await browser.newContext();
  await using _closeClientBrowser = { [Symbol.asyncDispose]: () => clientBrowser.close() };
  let bearer = "";
  let session = "";
  let site = "";
  let cue = "";

  await test.step("an MCP client registers, signs in, calls a tool, refreshes its token and calls a tool again", async () => {
    const signed = await signIn(clientBrowser);
    session = await webSession(clientBrowser);
    expect(signed.expiresIn).toBe(3600);
    expect((await tool(signed.access, "list", {})).refused).toBe(false);
    const refreshed = await appToken({
      grant_type: "refresh_token",
      refresh_token: signed.refresh,
      client_id: signed.client,
    });
    expect(refreshed.status).toBe(200);
    if (refreshed.tokens == null) throw new Error("the refresh gave no tokens");
    expect(refreshed.tokens.access).not.toBe(signed.access);
    expect((await tool(refreshed.tokens.access, "list", {})).refused).toBe(false);
    bearer = refreshed.tokens.access;
  });

  await test.step("a refresh fails once the session at Keycloak ended, and the client must sign in again", async () => {
    // A second client, in its own context. The app's sign-in asks for offline_access, whose
    // offline tokens survive a browser sign-out: revoke alice's consent and offline tokens for
    // the app's client at Keycloak, which makes the refresh fail.
    const other = await browser.newContext();
    await using _closeOther = { [Symbol.asyncDispose]: () => other.close() };
    const signed = await signIn(other);
    await endIssuerSession();
    const grant = { grant_type: "refresh_token", refresh_token: signed.refresh, client_id: signed.client };
    const refused = await appToken(grant);
    expect(refused.status).toBe(400);
    expect(refused.error).toBe("invalid_grant");
    // The refusal deleted the grant: its tokens are gone too.
    expect((await appToken(grant)).error).toBe("invalid_grant");
    expect((await mcp(signed.access, "tools/call", { name: "list", arguments: {} })).status).toBe(401);
  });

  await test.step("the MCP server says how to use the app: its instructions and the tool descriptions", async () => {
    const started = await rpc(bearer, "initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "test", version: "1.0.0" },
    });
    const instructions = String(Reflect.get(started, "instructions"));
    for (const phrase of [
      // The workflow.
      "Call remote",
      "git clone",
      "git switch -c",
      "git push origin",
      "Push one draft at a time",
      "Call list again until",
      "Call show",
      "call publish with the draft and its commit",
      "update @beff/aula-cli to the version of the app",
      "lucas-video-01-edit-1219",
      "A draft is a branch with a name",
      "the branch is its id",
      "The first push of a branch names the draft from the subject of its first new commit",
      "the title of the version is the draft's name",
      "A draft branch stays taken forever",
      "Never rebase or force push",
      "retry a pipeline that stopped or failed because of the install, not one whose video has errors",
      // What a repository must have.
      "aula.json at the top",
      "package.json and package-lock.json",
      "npm ci",
      "@beff/aula-cli in the dependencies",
      'The language of this app, en, as the "language" of aula.json',
      // How long a build takes.
      "call list again after about 15 seconds",
      // The build has no Internet.
      "The build has no Internet",
      "registry.npmjs.org",
      "aula's hosted files",
      // The tokens.
      "the git URL holds no token",
      "If git says that the token expired, call remote again and run the git config command that it gives.",
      "One token per clone",
      "Do not give a token to the person",
      "do not write it into a commit",
      "Each commit must have the email of the signed-in person as its committer",
      "The author is not checked",
      // The two forms of a link.
      `${APP}/r/<repository>/@<commit>/<video>/`,
      `${APP}/r/<repository>/<video>/`,
    ]) {
      expect(instructions).toContain(phrase);
    }
    expect(instructions).not.toContain("<video> part");
    expect(instructions).not.toContain("/v/<id>/");
    expect(instructions).not.toContain("A video with no repository");
    const tools: unknown = Reflect.get(await rpc(bearer, "tools/list", {}), "tools");
    const names: string[] = Array.isArray(tools) ? tools.map((one) => String(Reflect.get(Object(one), "name"))) : [];
    expect(names).not.toContain("upload");
    expect(names).toContain("voices");
    expect(names).not.toContain("narrators");
    for (const name of names) expect(name).not.toMatch(/approve|verdict/i);
    const description = (name: string): string => {
      const found: unknown = Array.isArray(tools)
        ? tools.find((one) => Reflect.get(Object(one), "name") === name)
        : null;
      return String(Reflect.get(Object(found), "description"));
    };
    for (const phrase of [
      "git config",
      "refused as a whole",
      "Push one draft at a time",
      "Authorization header",
      "not in the URL",
      "a force push",
      "One token per clone",
    ]) {
      expect(description("remote")).toContain(phrase);
    }
    for (const phrase of [
      "the step that failed",
      "the last 20,000 characters",
      "building: <step>",
      `each as "<name> (<id>)"`,
      "with its latest version (its number and title)",
      "A published or closed draft is not listed",
      "older aula than this app",
    ]) {
      expect(description("list")).toContain(phrase);
    }
    expect(description("list")).not.toContain("<video> part");
    for (const phrase of ["one new commit, a new version", "merge main into the draft", "squashed"]) {
      expect(description("publish")).toContain(phrase);
    }
    expect(description("publish")).not.toMatch(/approv|verdict/i);
    for (const phrase of [
      "same kind and input",
      "the newest pipeline of that input is ended",
      "<project>@<commit>/<kind>/<n>",
      "no automatic retries",
    ]) {
      expect(description("retry")).toContain(phrase);
    }
  });

  // The source in git: the repository "finance", cloned and pushed with real git through the Worker.
  // Each push to a branch is built in a Container (Docker, of `wrangler dev`).
  const work = join(temp.path, "finance");
  const main = () => git(work, "ls-remote", "origin", "refs/heads/main").output.split("\t")[0] ?? "";
  const commits: Record<string, string> = {};
  /** A branch of `from` with `change` applied, committed and pushed: its commit. */
  const branch = async (name: string, from: string, change: () => Promise<void>) => {
    gitOk(work, "switch", "-c", name, from);
    await change();
    gitOk(work, "add", ".");
    gitOk(work, "commit", "-m", name);
    gitOk(work, "push", "origin", name);
    commits[name] = gitOk(work, "rev-parse", "HEAD");
  };
  /** Replaces `from` with `to` in the file `path` of the work tree. */
  const edit = async (path: string, from: string, to: string) => {
    const text = await readFile(join(work, path), "utf8");
    expect(text).toContain(from);
    await writeFile(join(work, path), text.replace(from, to));
  };
  /** The line of `list` of a branch of a repository: its commit, then its links, its errors or
   * `building`. */
  const listed = async (repository: string, name: string): Promise<string> => {
    const { text } = await tool(bearer, "list", {});
    const all = text.split("\n");
    const start = all.findIndex((line) => line.includes(` (${repository}): `) && !line.startsWith(" "));
    if (start === -1) return "";
    // The lines of the repository: up to the next line that is not indented (the next repository).
    const next = all.slice(start + 1).findIndex((line) => !line.startsWith(" "));
    const lines = all.slice(start + 1, next === -1 ? all.length : start + 1 + next);
    const at = lines.findIndex((line) =>
      name === "main" ? line.startsWith("  main @") : line.includes(` (${name}) @`),
    );
    if (at === -1) return "";
    const rest = lines.slice(at + 1);
    const end = rest.findIndex((line) => !line.startsWith("    "));
    return [lines[at], ...rest.slice(0, end === -1 ? rest.length : end)].join("\n");
  };
  const preview = (name: string, video: string) => `${APP}/r/finance/@${commits[name] ?? ""}/${video}/`;
  /** The second repository, of one video, and the commit of its branch. */
  const onboarding = join(temp.path, "onboarding");
  let firstWeek = "";
  /** The commit of the draft of each row of the build contract (CONTRACT_ROWS), by its version. */
  const rowCommits: Record<string, string> = {};

  await test.step("with no project, the home page says what a project is, and New project asks for a name", async () => {
    const first = await clientBrowser.newPage();
    await first.goto(`${APP}/`);
    await expect(first.getByRole("heading", { level: 1, name: "Projects", exact: true })).toBeVisible();
    await expect(first.getByText("A project keeps related videos together in playlists.")).toBeVisible();
    await first.getByRole("button", { name: "New project", exact: true }).click();
    const dialog = first.getByRole("dialog", { name: "New project" });
    const name = dialog.getByRole("textbox", { name: "Name", exact: true });
    await expect(name).toBeFocused();
    await expect(dialog.getByText(`${new URL(APP).host}/projects/`)).toBeVisible();
    // The Worker refuses the empty name: its message is at the field, and no other message shows.
    await name.press("Enter");
    await expect(name).toHaveAccessibleDescription("Type a name.");
    await expect(name).toBeFocused();
    await expect(dialog.getByRole("textbox")).toHaveCount(1);
    await first.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await first.close();
  });

  await test.step("remote makes a repository; a branch push goes through, also one over 1 MiB, and list shows it at once", async () => {
    expect((await tool(bearer, "list", {})).text).toContain("no repository yet");
    expect((await tool(bearer, "remote", { repository: "../finance" })).refused).toBe(true);
    const remote = await remoteGit(bearer, "finance");
    expect(remote.command).toContain('-c user.name="Alice Example"');
    expect(remote.command).toContain('-c user.email="alice@example.com"');
    gitShellOk(temp.path, remote.command);
    expect(gitOk(work, "remote", "get-url", "origin")).toBe(remote.url);
    expect(gitOk(work, "remote", "get-url", "origin")).not.toContain(remote.token);
    expect(gitOk(work, "config", "user.name")).toBe("Alice Example");
    expect(gitOk(work, "config", "user.email")).toBe("alice@example.com");
    // The repository with recording.bin (2 MiB): over 1 MiB, git sends a
    // probe request first (its body is only a flush, 0000).
    await cp(source, work, { recursive: true });
    gitOk(work, "switch", "-c", "maria/two-columns");
    gitOk(work, "add", ".");
    gitOk(work, "commit", "-m", "two columns");
    gitOk(work, "push", "origin", "maria/two-columns");
    commits["maria/two-columns"] = gitOk(work, "rev-parse", "HEAD");
    // The guard writes the head and an accepted pipeline when Artifacts accepts the push: list shows
    // the draft before the push event starts the Workflow.
    expect(await listed("finance", "maria/two-columns")).toMatch(
      /^ {2}two columns \(maria\/two-columns\) @[0-9a-f]{40}: building: [a-zA-Z: ]+, \d+ s$/,
    );
  });

  await test.step("an expired or wrong token, or two tokens, says how to fix it, and a push and fetch after the refresh work", async () => {
    const message = `fatal: remote error: the aula-cloud token of this clone expired. Call the tool remote of aula-cloud with the repository "finance", then run: git config http.${APP}/git/.extraHeader "Authorization: Bearer <the new token>"`;
    const fresh = await remoteGit(bearer, "finance");
    // Artifacts does not check the expiry in the text of the token: it keeps the expiry with the
    // token. Change one character of the token itself so Artifacts refuses it with 401, as it
    // refuses an expired token.
    const query = fresh.token.indexOf("?");
    const end = query < 0 ? fresh.token.length : query;
    expect(end).toBeGreaterThan(0);
    const wrong = `${fresh.token.slice(0, end - 1)}${fresh.token.charAt(end - 1) === "0" ? "1" : "0"}${fresh.token.slice(end)}`;
    expect(wrong).not.toBe(fresh.token);
    gitOk(work, "config", `http.${APP}/git/.extraHeader`, `Authorization: Bearer ${wrong}`);
    const pushed = git(work, "push", "origin", "HEAD:refs/heads/wrong-token");
    expect(pushed.status).not.toBe(0);
    expect(pushed.output).toContain(message);
    const fetched = git(work, "fetch", "origin");
    expect(fetched.status).not.toBe(0);
    expect(fetched.output).toContain(message);
    const remote = await remoteGit(bearer, "finance");
    gitOk(work, "config", `http.${APP}/git/.extraHeader`, `Authorization: Bearer ${remote.token}`);
    gitOk(work, "push", "origin", "maria/two-columns");
    gitOk(work, "fetch", "origin");
    expect(gitOk(work, "ls-remote", "origin", "refs/heads/wrong-token")).toBe("");
    // A -c with a second token, in a clone that keeps one: git sends two Authorization headers.
    const twice = git(
      work,
      "-c",
      `http.${APP}/git/.extraHeader=Authorization: Bearer ${fresh.token}`,
      "push",
      "origin",
      "HEAD:refs/heads/two-tokens",
    );
    expect(twice.status).not.toBe(0);
    expect(twice.output).toContain(
      `fatal: remote error: this request has two Authorization headers. A clone keeps one token: call the tool remote of aula-cloud with the repository "finance", then run: git config http.${APP}/git/.extraHeader "Authorization: Bearer <the new token>" (it replaces the old one), and do not also pass -c`,
    );
  });

  await test.step("a second remote clones the branch back", async () => {
    const back = join(temp.path, "finance-back");
    const remote = await remoteGit(bearer, "finance");
    const clone = remote.command.replace("git clone ", "git clone --branch maria/two-columns ");
    gitShellOk(temp.path, `${clone} ${shellQuote(back)}`);
    expect(gitOk(back, "remote", "get-url", "origin")).toBe(remote.url);
    expect(gitOk(back, "rev-parse", "HEAD")).toBe(commits["maria/two-columns"]);
    // The same bytes. `equals`: a deep equality of the two buffers of 17 MB takes about 20 s, and
    // blocks the event loop that long.
    const cloned = await readFile(join(back, "recording.bin"));
    expect(cloned.equals(await readFile(join(work, "recording.bin")))).toBe(true);
  });

  // The other branches start from the first commit: their builds run at the same time.
  const base = commits["maria/two-columns"] ?? "";
  let firstHosted: string[] = [];
  await test.step("the first build gets each hosted file that its site names from aula's host one time, and stores one player", async () => {
    await expect
      .poll(
        async () => {
          const line = await listed("finance", "maria/two-columns");
          return line.includes(": building") ? "" : line;
        },
        { timeout: 300_000, intervals: [2000] },
      )
      .toContain(preview("maria/two-columns", "two-columns"));
    // The build made new cues, and started one Container.
    expect(aiCalls().length).toBeGreaterThan(0);
    expect(containerStarts(base)).toBe(1);
    firstHosted = [...cloud.host.requests];
    expect(new Set(firstHosted).size, firstHosted.join("\n")).toBe(firstHosted.length);
    expect(firstHosted).toContain(new URL(hostedUrl).pathname);
    for (const key of siteHosted) {
      expect(firstHosted, key).toContain(`/${CDN_FOLDER}${key}`);
      expect(await local.r2Has(`cdn/${key}`), key).toBe(true);
    }
    // The player is in R2 by its id (`npm.id`), its files by their SHA-256, not by an aula version.
    const [first, ...more] = storedPlayers();
    expect(more).toEqual([]);
    expect(first?.blobs).toBeGreaterThan(0);
    expect(await local.r2Has(`npm/${first?.player ?? ""}.json`)).toBe(true);
    // The result of a build is at its pipeline id, and no route writes a running/ object.
    expect(await local.r2Has(`pipelines/finance@${base}/build/1.json`)).toBe(true);
    for (const step of ["site", "narration"])
      expect(await local.r2Has(`pipelines/finance@${base}/build/1/steps/${step}.json`)).toBe(true);
    expect(await local.r2Has(`pipelines/finance@${base}/build/1.snapshot.json`)).toBe(true);
    expect(await local.r2Has(`running/finance/${base}.json`)).toBe(false);
  });

  await test.step("the same push event twice makes one pipeline", async () => {
    // Push the same commit to another branch: Artifacts sends a second push event for the same
    // commit, and the Pipeline of the commit accepts and runs one pipeline.
    gitOk(work, "push", "origin", `${base}:refs/heads/same-commit-base`);
    await expect
      .poll(() => listed("finance", "same-commit-base"), { timeout: 60_000, intervals: [500] })
      .toContain(`@${base}: `);
    expect(
      await local.d1Rows(`SELECT id, kind, n FROM pipelines WHERE repository = 'finance' AND "commit" = '${base}'`),
    ).toEqual([{ id: `finance@${base}/build/1`, kind: "build", n: 1 }]);
  });

  await test.step("each push starts a build", async () => {
    // A second repository, of one video: its build runs with those of finance.
    const remote = await remoteGit(bearer, "onboarding");
    gitShellOk(temp.path, `${remote.command} ${shellQuote(onboarding)}`);
    expect(gitOk(onboarding, "remote", "get-url", "origin")).toBe(remote.url);
    await cp(onboardingSource, onboarding, { recursive: true });
    gitOk(onboarding, "switch", "-c", "first-week");
    gitOk(onboarding, "add", ".");
    gitOk(onboarding, "commit", "-m", "your first week");
    gitOk(onboarding, "push", "origin", "first-week");
    firstWeek = gitOk(onboarding, "rev-parse", "HEAD");
    // The rows of the build contract: first-week with a released aula from npm, built with the
    // others.
    for (const row of CONTRACT_ROWS) {
      const rowSource = await testRepository(temp.path, row, `onboarding-${row}`, ONBOARDING);
      gitOk(onboarding, "switch", "-c", rowDraft(row), firstWeek);
      for (const file of ["package.json", "package-lock.json"]) await cp(join(rowSource, file), join(onboarding, file));
      gitOk(onboarding, "commit", "-am", `aula ${row}`);
      gitOk(onboarding, "push", "origin", rowDraft(row));
      rowCommits[row] = gitOk(onboarding, "rev-parse", "HEAD");
    }
    gitOk(onboarding, "switch", "first-week");
    await branch("bob/columns", base, () => edit(COLUMNS, "say`Two Columns`", "say`Two Columns by Bob`"));
    // Carol's chapter also has code that asks every window above it to publish: the card of show
    // plays it, and the host gets no such call. Her video has music: the card plays its stems, which
    // the site list names on the app. The track and the seed of a video of the pages fixtures pick
    // its stems, which the asset cache has (build-sites.ts).
    await branch("carol/columns", base, async () => {
      await edit(COLUMNS, "say`Two Columns`", "say`Two Columns by Carol`");
      await edit(COLUMNS, "music: false", 'music: { seed: "a-second-music-video" }');
      await edit(COLUMNS, "  theme,\n", '  theme: { ...theme, music: { track: "major-125" } },\n');
      await edit(CHAPTER, "export default AulaChapter(", `${INTRUDER}export default AulaChapter(`);
    });
    await branch("broken", base, () =>
      edit(CHAPTER, "export default AulaChapter(", 'throw new Error("a broken chapter");\nexport default AulaChapter('),
    );
    await branch("portuguese", base, () => edit("aula.json", '"language": "en"', '"language": "pt-BR"'));
    // The fake host gives other bytes for the files of this voice: the build fails, and R2 keeps
    // none of them.
    for (const path of hostedPathsOfVoice("phonon/zoey")) cloud.host.corrupt.add(path);
    await branch("zoey", base, () => edit("aula.json", '"phonon/maeve"', '"phonon/zoey"'));
    // Its aula writes an npm.id that its aula-npm/ does not have: the Worker refuses the build.
    await branch("npm-id", base, async () => {
      await writeFile(join(work, "npm-id-install.cjs"), NPM_ID_INSTALL);
      await writeFile(join(work, "npm-id-after.cjs"), NPM_ID_AFTER);
      await edit(
        "package.json",
        '"private": true,',
        '"private": true,\n  "scripts": { "postinstall": "node npm-id-install.cjs" },',
      );
    });
    await branch("local-initial", base, () => edit("theme.ts", "cloud-aura2/pandora", "aula/george"));
    // aula-cloud builds only a repository whose aula.json sets cloud.
    await branch("no-cloud", base, () => edit("aula.json", `\n  "cloud": "${HOSTED_ORIGIN}",`, ""));
    // The dev AI fails a text with the word xyzzy in the narration step.
    await branch("mute", base, async () => {
      await edit(CHAPTER, "say`it owes deposits.`", "say`it owes xyzzy deposits.`");
      await writeFile(join(work, "speech-install.cjs"), SPEECH_INSTALL);
      await writeFile(join(work, "speech-probe.cjs"), SPEECH_PROBE);
      await edit(
        "package.json",
        '"private": true,',
        '"private": true,\n  "scripts": { "postinstall": "node speech-install.cjs" },',
      );
    });
    // Code of the repository: npm ci runs the preinstall script of the repository's package.json.
    // The branch has no package, so its Container installs nothing.
    await branch("egress", base, async () => {
      await writeFile(join(work, "probe.cjs"), probe(hostedUrl));
      const bare = { name: "finance", private: true, scripts: { preinstall: "node probe.cjs" } };
      await writeFile(join(work, "package.json"), JSON.stringify(bare, null, 2) + "\n");
      const lock = { name: "finance", lockfileVersion: 3, requires: true, packages: { "": { name: "finance" } } };
      await writeFile(join(work, "package-lock.json"), JSON.stringify(lock, null, 2) + "\n");
    });
  });

  await test.step("a push with another committer email is refused; the author is not checked", async () => {
    const name = "bob-wrong-email";
    // From the commit of portuguese: its build fails at once, and adds no full build to the others.
    gitOk(work, "switch", "-c", name, commits["portuguese"] ?? "");
    await writeFile(join(work, "committer.txt"), "from bob\n");
    gitOk(work, "add", "committer.txt");
    gitOk(work, "-c", "user.email=bob@acme.com", "commit", "-m", "committed by bob");
    const wrong = gitOk(work, "rev-parse", "HEAD");
    const push = git(work, "push", "origin", name);
    expect(push.status).not.toBe(0);
    expect(push.output).toContain(
      `commit ${wrong.slice(0, 7)} has the committer bob@acme.com, but this token is for alice@example.com.\nRun: git config user.email alice@example.com, then amend the commit and push again.`,
    );
    expect(refOf(work, `refs/heads/${name}`)).toBe("");
    // Amend with the clone's user.email as the committer, and another person as the author.
    gitOk(work, "commit", "--amend", "--no-edit", "--author", "Bob <bob@acme.com>");
    const amended = gitOk(work, "rev-parse", "HEAD");
    gitOk(work, "push", "origin", name);
    expect(refOf(work, `refs/heads/${name}`)).toBe(amended);
    commits[name] = amended;
  });

  await test.step("the builds list shows a build while it is building, and then its state", async () => {
    await expect
      .poll(() => writerHtml(session, "/builds"), { timeout: 180_000, intervals: [1000] })
      .toMatch(/"state":"(?:accepted|queued|running)"/);
  });
  await test.step("each push is built: list gives its step while it runs, then its links or its errors", async () => {
    const names = [
      ...Object.keys(commits).map((name) => ["finance", name] as const),
      ["onboarding", "first-week"] as const,
      ...CONTRACT_ROWS.map((row) => ["onboarding", rowDraft(row)] as const),
    ];
    const building: string[] = [];
    await expect
      .poll(
        async () => {
          const lines = await Promise.all(names.map(([repository, name]) => listed(repository, name)));
          const now = lines.filter((line) => line.includes(": building"));
          building.push(...now);
          return now;
        },
        {
          timeout: 300_000,
          intervals: [2000],
        },
      )
      .toEqual([]);
    // A build that is not ended gives its step ("not started" before its run takes it, "in the
    // queue" before it has a slot) and the seconds since the push.
    for (const line of building) expect(line).toMatch(/: building(: [a-zA-Z: ]+(, \d+\/\d+ cues)?, \d+ s)?$/);
    // After the build, the time of each step, from the push to the store of the site.
    const times =
      /^ {4}wait \d+ s · Container start \d+ s · git checkout \d+ s · npm ci \d+ s · aula check \d+ s · aula build \d+ s · hosted files \d+ s · store \d+ s · narration \d+ s \(total \d+ s\)$/;
    const changes = /^ {4}changes \d+ videos?, \d+ chapters? · base none$/;
    for (const name of ["maria/two-columns", "bob/columns", "carol/columns"]) {
      const [line, changesLine, steps] = (await listed("finance", name)).split("\n");
      const draftName = name === "maria/two-columns" ? "two columns" : name;
      expect(line).toBe(
        `  ${draftName} (${name}) @${commits[name] ?? ""}: ${preview(name, "two-columns")} ${preview(name, "two-columns-short")} (finance@${commits[name] ?? ""}/build/1)`,
      );
      expect(changesLine).toMatch(changes);
      expect(steps).toMatch(times);
    }
    const [firstWeekLine, firstWeekChanges, firstWeekSteps] = (await listed("onboarding", "first-week")).split("\n");
    expect(firstWeekLine).toBe(
      `  your first week (first-week) @${firstWeek}: ${APP}/r/onboarding/@${firstWeek}/two-columns-short/ (onboarding@${firstWeek}/build/1)`,
    );
    expect(firstWeekChanges).toMatch(changes);
    expect(firstWeekSteps).toMatch(times);
    // Each row of the build contract passes, with the links of its video and its older aula.
    for (const row of CONTRACT_ROWS) {
      const commit = rowCommits[row] ?? "";
      const [rowLine, rowAula] = (await listed("onboarding", rowDraft(row))).split("\n");
      expect(rowLine).toBe(
        `  aula ${row} (${rowDraft(row)}) @${commit}: ${APP}/r/onboarding/@${commit}/two-columns-short/ (onboarding@${commit}/build/1)`,
      );
      expect(rowAula).toBe(`    aula ${row} (the app is on ${VERSION})`);
    }
    const broken = await listed("finance", "broken");
    expect(broken).toContain("the build failed");
    expect(broken).toContain("aula build failed");
    expect(broken).toContain("a broken chapter");
    expect(broken).not.toContain(APP);
    expect(
      (
        await fetch(preview("broken", "two-columns"), {
          redirect: "manual",
          headers: { Cookie: `aula-session=${session}` },
        })
      ).status,
    ).toBe(404);
    expect(await listed("finance", "local-initial")).toMatch(/choose a cloud voice/i);
    const noCloud = await listed("finance", "no-cloud");
    expect(noCloud).toContain('aula.json has no cloud: set "cloud": "');
    expect(noCloud).not.toContain("aula build failed");
    const mute = await listed("finance", "mute");
    expect(mute).toContain("aula narrate failed");
    expect(mute).toContain("Cloudflare AI (@cf/deepgram/aura-2-en)");
    expect(mute).toMatch(/the dev AI fails the text "[^"]*it owes xyzzy deposits\."/);
    expect(mute).not.toContain(APP);
    // The speech service refuses a sentence that is not of the build.
    expect(mute).toContain("another sentence: HTTP 403");
    // Each cue that a build made is in R2, and a build of the same cues again calls no model.
    const enCalls = aiCalls();
    expect(enCalls.map(({ text }) => text)).not.toContain(FREE_SPEECH);
    expect(enCalls.some(({ text }) => text.includes("it owes deposits."))).toBe(true);
    expect(enCalls.length).toBeGreaterThan(0);
    for (const call of enCalls) {
      expect(call.model).toBe("@cf/deepgram/aura-2-en");
      expect(call.speaker).toBe("pandora");
      expect(call.input).toMatchObject({ encoding: "linear16", container: "wav" });
    }
    // The host refuses another language before the check.
    const portuguese = await listed("finance", "portuguese");
    expect(portuguese).toContain("the repository is in pt-BR: this install builds repositories in en");
    expect(portuguese).not.toContain("aula build failed");
    // A hosted file with other bytes fails the build before it passes, and R2 does not keep it.
    const zoey = await listed("finance", "zoey");
    expect(zoey).toContain("hosted files failed");
    const wrong = new RegExp(`${cloud.host.url}/${CDN_FOLDER}(\\S+) does not have its SHA-256`).exec(zoey);
    expect(wrong, zoey).not.toBeNull();
    expect(await local.r2Has(`cdn/${wrong?.[1] ?? ""}`)).toBe(false);
    expect(zoey).not.toContain(APP);
    // A build whose aula-npm/ does not have the id npm.id is refused, and R2 has no player of it.
    const npmId = await listed("finance", "npm-id");
    expect(npmId).toMatch(
      new RegExp(
        `the site of aula build is refused: the files of aula-npm/ have the id [0-9a-f]{64}, not npm\\.id ${"0".repeat(64)}`,
      ),
    );
    expect(npmId).not.toContain(APP);
    expect(await local.r2Has(`npm/${"0".repeat(64)}.json`)).toBe(false);
    // The other builds got no hosted file of the first build from aula's host, and stored no
    // player: they have the player bytes of the first build. Each row of the build contract
    // stores the player of its aula.
    for (const path of firstHosted) expect(asked(path), path).toBe(1);
    expect(storedPlayers()).toHaveLength(1 + CONTRACT_ROWS.length);
  });

  await test.step("the builds list has the passed and failed states, and a failed build names its step", async () => {
    const html = await writerHtml(session, "/builds");
    expect(html).toContain('"state":"passed"');
    expect(html).toContain('"state":"failed"');
    expect(html).toContain('"step":"site"');
  });

  await test.step("with no route to aula's host, a repository whose cloud is the app checks with the hosted files of the app", async () => {
    // A repository of two-columns whose aula.json names the app as its cloud, with the packages of the
    // fixtures, and an empty asset cache: the CLI must download the voice weights.
    const root = join(temp.path, "cloud-root");
    await cp(join(ROOT, "fixtures/two-columns"), join(root, "two-columns"), { recursive: true });
    await symlink(join(ROOT, "fixtures/node_modules"), join(root, "node_modules"));
    await writeFile(join(root, "package.json"), JSON.stringify({ name: "cloud-root", private: true, type: "module" }));
    await writeFile(
      join(root, "aula.json"),
      JSON.stringify({ entry: "./index.ts", theme: "./theme.ts", language: "en", cloud: APP }),
    );
    await writeFile(
      join(root, "theme.ts"),
      'const theme = {narration:{narrator:"cloud-aura2/pandora"}};\nexport default theme;\n',
    );
    await writeFile(join(root, "index.ts"), 'export { default } from "./two-columns/index.ts";\n');
    const cache = join(temp.path, "cloud-cache");
    const env = { ...OFFLINE, AULA_CACHE: cache };
    const blocked = spawnSync(
      process.execPath,
      ["-e", `fetch("${HOSTED_ORIGIN}/").then(() => process.exit(0), () => process.exit(3))`],
      { env, timeout: 30_000 },
    );
    expect(blocked.status).toBe(3);
    const aula = (...args: string[]) => {
      const done = spawnSync(process.execPath, [CLI, ...args], { cwd: root, env, encoding: "utf8", timeout: 300_000 });
      expect(done.status, done.stdout + done.stderr).toBe(0);
    };
    aula("check");
    expect(existsSync(join(cache, hostedSha256, hostedName))).toBe(true);
  });

  await test.step("code in the Container reaches only npm's registry and the hosted files of R2", async () => {
    const egress = await listed("finance", "egress");
    expect(egress).toContain("npm ci failed");
    for (const line of [
      "GET https://example.com/ blocked",
      "GET http://example.com/ blocked",
      "GET http://1.1.1.1/ blocked",
      "GET https://1.1.1.1/ blocked",
      "TCP 1.1.1.1:80 blocked",
      "TCP github.com:22 blocked",
      "GET https://registry.npmjs.org/left-pad 200",
      "PUT https://registry.npmjs.org/left-pad 403",
      `GET ${HOSTED_ORIGIN}/ 403`,
      `GET ${HOSTED_ORIGIN}/aula-cdn/aula-voice/models/aula-voice/aula-voice-${"0".repeat(8)}.avw 404`,
      `GET ${HOSTED_ORIGIN}/aula-voice/models/aula-voice/aula-voice-${"0".repeat(8)}.avw 403`,
      `GET ${hostedUrl} 200 ${hostedSha256}`,
      "POST http://source/finance.git/git-receive-pack 403",
      // The Container gets the speech service only after its site is in R2.
      "POST http://narration/speech?voice=cloud-aura2/pandora blocked",
    ]) {
      expect(egress, line).toContain(line);
    }
  });

  // After the builds: the first Container start makes Docker change the machine's network, and
  // Chromium fails requests in flight with ERR_NETWORK_CHANGED, which stops the page load. The
  // cloud project preloads a filter of Chromium's network-change detector (playwright.config.ts);
  // signing in after the builds also keeps the browser idle while the Containers stop.
  await test.step("the web app signs in at Keycloak", async () => {
    const link = `${APP}/projects/finance/tree/${commits["maria/two-columns"] ?? ""}?tab=commits`;
    await page.goto(link);
    await page.waitForURL((url) => url.href.startsWith(`${ISSUER}/protocol/openid-connect/auth`));
    await page.locator("#username").fill("alice");
    await page.locator("#password").fill("alice");
    await page.locator("#kc-login").click();
    await page.waitForURL(link);
    await page.goto(`${APP}/`);
    await expect(page.getByRole("button", { name: "alice@example.com" })).toBeVisible();
  });

  await test.step("the preview link of a commit stays on the app and plays in its frame", async () => {
    const single = await frameUrlOf(`${APP}/r/onboarding/@${firstWeek}/?t=2`, session);
    expect(new URL(single).searchParams.get("t")).toBe("2");
    const link = preview("maria/two-columns", "two-columns");
    expect(new URL(await frameUrlOf(link + "?t=3", session)).searchParams.get("t")).toBe("3");
    const target = await fetch(link, {
      redirect: "manual",
      headers: { Cookie: `aula-session=${session}` },
    });
    expect(target.status).toBe(200);
    // No kept setting: the player full of aula-cloud starts with the voice of the build (the
    // narrator of the page data), speaks its cues at once and downloads no voice model.
    const cueRequest = page.waitForRequest(/\/aula-cue\/[0-9a-f]{64}$/, { timeout: 120_000 });
    const pageRequests: string[] = [];
    const ask = (request: { url(): string }) => {
      pageRequests.push(request.url());
    };
    page.on("request", ask);
    const answer = await page.goto(link);
    expect(page.url()).toBe(link);
    expect(answer?.headers()["cross-origin-opener-policy"]).toBe("same-origin");
    expect(answer?.headers()["cross-origin-embedder-policy"]).toBe("require-corp");
    const bar = page.locator(".aula-top-bar");
    await expect(bar).toBeVisible();
    await expect(bar.locator('[aria-current="true"]')).toHaveText("Two Columns");
    // Code mode is off: the menu of a video of a draft has the project, the draft, then the video.
    await bar.getByRole("button", { name: "Options" }).click();
    const options = page.getByRole("menu", { name: "Options" });
    await expect(options.getByRole("menuitem").nth(0)).toHaveAttribute("href", "/projects/finance");
    await expect(options.getByRole("menuitem").nth(1)).toHaveAttribute(
      "href",
      "/projects/finance/drafts/maria/two-columns",
    );
    await expect(options.getByRole("menuitem").nth(2)).toHaveAttribute("aria-current", "true");
    await page.keyboard.press("Escape");
    const frame = await page.locator("iframe").getAttribute("src");
    if (frame == null) throw new Error("the video page has no frame");
    expect(frame).toMatch(new RegExp(`^${MEDIA}/s/[a-z2-7]+/two-columns/\\?grant=`));
    const hostRequests = cloud.host.requests.length;
    await plays(page);
    cue = (await cueRequest).url().split("/").pop() ?? "";
    page.off("request", ask);
    expect(pageRequests.filter((url) => url.endsWith(`/${hostedName}`))).toEqual([]);
    // The video plays with no request to aula's host.
    expect(cloud.host.requests.length).toBe(hostRequests);
    // The built site serves a Range request of a file of its tar and a 404 for a missing path.
    const id = /\/s\/([a-z2-7]+)\//.exec(frame)?.[1] ?? "";
    expect(id).not.toBe("");
    site = id;
    const videoPage = `${MEDIA}/s/${id}/two-columns/`;
    const mediaCookie = (await page.context().cookies(videoPage)).find((one) => one.name === "aula-media")?.value ?? "";
    expect(mediaCookie).not.toBe("");
    const headers = { Cookie: `aula-media=${mediaCookie}` };
    const path = await manifestUrl(videoPage, async (url) => (await fetch(url, { headers })).text());
    const ranged = await fetch(path, { headers: { ...headers, Range: "bytes=0-99" } });
    expect(ranged.status).toBe(206);
    const full = Buffer.from(await (await fetch(path, { headers })).arrayBuffer());
    expect(ranged.headers.get("content-range")).toBe(`bytes 0-99/${String(full.length)}`);
    expect(Buffer.from(await ranged.arrayBuffer()).equals(full.subarray(0, 100))).toBe(true);
    expect((await fetch(`${MEDIA}/s/${id}/not-in-the-site`, { headers })).status).toBe(404);
    // The build made every cue that its player asks for: a cue of no build is a 404.
    expect((await fetch(`${MEDIA}/s/${id}/aula-cue/${"0".repeat(64)}`, { headers })).status).toBe(404);
    // The host data of contract 1: the hosted files at the root, the cues in the site.
    const host = await fetch(`${MEDIA}/s/${id}/aula-host.json`, { headers });
    expect(host.status).toBe(200);
    expect(host.headers.get("cache-control")).toBe("no-store");
    expect(await host.json()).toEqual(HOST_DATA);
    // The names and the cache headers of the site (ADR 44).
    await servedNames(`${MEDIA}/s/${id}/`, { headers });
    // A page is asked for again each time, with the cookie: the grant was for the first load.
    const etag = (await fetch(videoPage, { headers })).headers.get("etag") ?? "";
    const known = await fetch(videoPage, { headers: { ...headers, "If-None-Match": etag } });
    expect(known.status).toBe(304);
    expect(known.headers.get("cache-control")).toBe("no-cache");
    expect((await fetch(videoPage, { headers: { "If-None-Match": etag } })).status).toBe(403);
    const opened = page.frames().find((one) => one.url() === videoPage);
    if (opened == null) throw new Error("the page has no frame of the video");
    await opened.evaluate(() => {
      window.location.reload();
    });
    await plays(page);
  });

  await test.step("Cloud speaks the video from the cues of its build at once, with captions, and calls no model", async () => {
    const calls = aiCalls().length;
    // Still no kept setting: "Use initial" is the voice of the build.
    await page.goto(preview("maria/two-columns", "two-columns"));
    const frame = page.frameLocator("iframe");
    const player = frame.locator("main");
    await expect(player).toHaveAttribute("data-build", "done", { timeout: 120_000 });
    await expect(frame.locator(".info .playing-voice")).toHaveText("voice Pandora", {
      timeout: 120_000,
    });
    // The page of the site is the player full: its Narrator row lists the voice of the build
    // first, as the initial voice.
    await press(frame.getByRole("button", { name: "Settings" }), frame);
    await frame.getByRole("menuitem", { name: /^Narrator/ }).click();
    const dialog = frame.getByRole("dialog", { name: "Narrator" });
    await expect(dialog.locator(".voices-list button").first()).toHaveAccessibleName(/^Use initial \(Pandora\)/);
    await expect(dialog.locator(".voices-list section button").first()).toHaveAttribute(
      "data-voice",
      "cloud-aura2/pandora",
    );
    await dialog.getByRole("button", { name: "Close" }).click();
    await expect(dialog).toBeHidden();
    await frame.locator("main .play").click();
    await expect(frame.locator("main .caption-text")).toHaveText(/\S/u, { timeout: 60_000 });
    await expect(frame.getByRole("alert")).toBeHidden();
    expect(aiCalls().length).toBe(calls);
  });

  await test.step("the player of each row of the build contract plays its video with the cloud voice", async () => {
    for (const row of CONTRACT_ROWS) {
      const commit = rowCommits[row] ?? "";
      await page.goto(`${APP}/r/onboarding/@${commit}/two-columns-short/`);
      const frame = page.frameLocator("iframe");
      const player = frame.locator("main");
      await expect(player).toHaveAttribute("data-build", "done", { timeout: 120_000 });
      // The player of each row starts with the initial narrator of the build.
      await expect(frame.locator(".build-tag .playing-voice"), row).toHaveText("voice cloud-aura2/pandora", {
        timeout: 120_000,
      });
      await frame.locator("main .play").click();
      // The first caption is enough: the row checks the contract, not the whole video.
      await expect(frame.locator("main .caption-text"), row).toHaveText(/\S/u, { timeout: 60_000 });
      await expect(frame.getByRole("alert")).toBeHidden();
    }
  });

  await test.step("watch gives the card URL of a video and its player: a page with no cookie reads them, another token gets 403", async () => {
    const result = await rpc(bearer, "tools/call", {
      name: "watch",
      arguments: { link: preview("maria/two-columns", "two-columns") },
    });
    expect(result["isError"], JSON.stringify(result)).not.toBe(true);
    const urls: unknown = result["structuredContent"];
    // The lite start data of contract 1: the site root of the card, the video and its page.
    const start: unknown = Reflect.get(Object(urls), "start");
    expect(start).toMatchObject({ contract: 1, video: "two-columns", page: "two-columns/" });
    const card = `${String(Reflect.get(Object(start), "site"))}${String(Reflect.get(Object(start), "page"))}`;
    const player = String(Reflect.get(Object(urls), "player"));
    const token = new RegExp(`^${MEDIA}/card/([\\w-]+\\.[\\w-]+)/s/${site}/two-columns/$`).exec(card)?.[1] ?? "";
    expect(token, "the card URL has a token").not.toBe("");
    const aula = playerIdOf(player);
    expect(aula, player).not.toBe("");
    // A video of another commit with the same player bytes has the same player URL: a browser
    // keeps one engine.
    const sameBytes = await rpc(bearer, "tools/call", {
      name: "watch",
      arguments: { link: preview("bob/columns", "two-columns") },
    });
    expect(String(Reflect.get(Object(sameBytes["structuredContent"]), "player"))).toBe(player);
    const html = await (await openFile(card)).text();
    // The page of a video sets its base at the site root (`../` from `<video>/`): the player
    // files it names relative to that base are served at /card/<token>/s/<id>/aula-npm/assets/.
    const baseHref = /<base href="([^"]*)" \/>/.exec(html)?.[1];
    expect(baseHref, "the page of the video names the site root as its base").toBe("../");
    const asset = /(?:src|href)="([^"]*aula-npm\/assets\/[^"]+\.js)"/.exec(html)?.[1] ?? "";
    expect(asset, "the page of the video loads a player file").not.toBe("");
    const assetUrl = new URL(asset, new URL(baseHref ?? "", card)).href;
    expect(assetUrl.startsWith(`${MEDIA}/card/${token}/s/${site}/aula-npm/assets/`), assetUrl).toBe(true);
    const assetBytes = Buffer.from(await (await openFile(assetUrl)).arrayBuffer());
    const manifest = await manifestUrl(card, async (url) => (await openFile(url)).text());
    const manifestName = manifest.slice(card.length);
    const bundle: unknown = await (await openFile(manifest)).json();
    expect(Reflect.get(Object(bundle), "title")).toBe("Two Columns");
    expect(await (await openFile(`${MEDIA}/card/${token}/s/${site}/aula-host.json`)).json()).toEqual(HOST_DATA);
    expect(cue).toMatch(/^[0-9a-f]{64}$/);
    expect(
      (await (await openFile(`${MEDIA}/card/${token}/s/${site}/aula-cue/${cue}`)).arrayBuffer()).byteLength,
    ).toBeGreaterThan(0);
    // The player of the aula version, with no token: the same bytes, for every card.
    const npmPath = assetUrl.slice(`${MEDIA}/card/${token}/s/${site}/aula-npm/`.length);
    const shared = await openFile(`${MEDIA}/aula-npm/${aula}/${npmPath}`);
    expect(shared.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    // The page of the card is asked for again each time, and the token still gives it.
    const cardPage = await openFile(card);
    expect(cardPage.headers.get("cache-control")).toBe("no-cache");
    const knownPage = await fetch(card, { headers: { "If-None-Match": cardPage.headers.get("etag") ?? "" } });
    expect(knownPage.status).toBe(304);
    await knownPage.body?.cancel();
    expect(Buffer.from(await shared.arrayBuffer()).equals(assetBytes)).toBe(true);
    expect((await fetch(`${MEDIA}/aula-npm/${aula}/two-columns/index.html`)).status).toBe(404);
    // No other path serves the player or a CDN file: not /public/player/<id>/, and not /<key>.
    expect((await fetch(`${MEDIA}/public/player/${aula}/${npmPath}`)).status).toBe(404);
    const [weights = ""] = siteHosted;
    for (const origin of [APP, MEDIA]) {
      const answer = await fetch(`${origin}/${weights}`);
      expect(answer.status, `${origin}/${weights}`).toBe(404);
      await answer.body?.cancel();
    }
    // A CDN file at /aula-cdn/<key> on both origins, for anyone; a key that aula's CDN does not
    // have is 404.
    for (const origin of [APP, MEDIA]) {
      const answer = await fetch(`${origin}/aula-cdn/${weights}`);
      expect(answer.status, `${origin}/aula-cdn/${weights}`).toBe(200);
      expect(answer.headers.get("access-control-allow-origin")).toBe("*");
      await answer.body?.cancel();
      const missing = `${origin}/aula-cdn/aula-voice/models/aula-voice/aula-voice-${"0".repeat(8)}.avw`;
      expect((await fetch(missing)).status, missing).toBe(404);
    }
    // A changed token, an expired token and a token of another site get 403.
    const [payload = "", signature = ""] = token.split(".");
    const changed = `${payload}.${signature.startsWith("A") ? "B" : "A"}${signature.slice(1)}`;
    const now = Math.floor(Date.now() / 1000);
    const expired = signedToken({ kind: "media-card", site, exp: now - 60 });
    const otherSite = signedToken({ kind: "media-card", site: "nosuchlinkxx", exp: now + 3600 });
    const grantKind = signedToken({ kind: "media-session", site, exp: now + 3600 });
    for (const bad of [changed, expired, otherSite, grantKind]) {
      const answer = await fetch(`${MEDIA}/card/${bad}/s/${site}/two-columns/${manifestName}`, {
        headers: { Origin: "null" },
      });
      expect(answer.status).toBe(403);
    }
    // A token that the tests sign for this site works: the 403s above come from their claims.
    expect(
      (
        await fetch(
          `${MEDIA}/card/${signedToken({ kind: "media-card", site, exp: now + 3600 })}/s/${site}/two-columns/${manifestName}`,
        )
      ).status,
    ).toBe(200);
    // /s/<id>/ still needs the grant or the cookie, but its player at /s/<id>/aula-npm/ is public.
    expect((await fetch(`${MEDIA}/s/${site}/two-columns/${manifestName}`)).status).toBe(403);
    const sitePlayer = await fetch(`${MEDIA}/s/${site}/aula-npm/${npmPath}`);
    expect(sitePlayer.status).toBe(200);
    expect(Buffer.from(await sitePlayer.arrayBuffer()).equals(assetBytes)).toBe(true);
    // watch refuses a link that is not a video of the app.
    const other = "https://example.com/r/finance/two-columns/";
    const refused = await tool(bearer, "watch", { link: other });
    expect(refused.refused).toBe(true);
    expect(refused.text).toContain(`${other} is not a link of this app`);
  });

  await test.step("publish refuses a failed build, and publishes onboarding: one squash commit, a version", async () => {
    const refusedShort = await tool(bearer, "publish", {
      base: "none",
      repository: "finance",
      draft: "maria/two-columns",
      commit: "c3d4",
    });
    expect(refusedShort.refused).toBe(true);
    const noRepository = { base: "none", repository: "nosuchrepository", draft: "maria/two-columns", commit: base };
    expect((await tool(bearer, "publish", noRepository)).refused).toBe(true);
    const notHead = await tool(bearer, "publish", {
      repository: "finance",
      draft: "bob/columns",
      base: "none",
      commit: base,
    });
    expect(notHead.refused).toBe(true);
    expect(notHead.text).toContain(`the draft bob/columns is at ${commits["bob/columns"] ?? ""}, not ${base}`);
    expect(main()).toBe("");
    expect(
      (
        await fetch(published("two-columns"), {
          redirect: "manual",
          headers: { Cookie: `aula-session=${session}` },
        })
      ).status,
    ).toBe(404);

    const broken = await tool(bearer, "publish", {
      base: "none",
      repository: "finance",
      draft: "broken",
      commit: commits["broken"] ?? "",
    });
    expect(broken.refused).toBe(true);
    expect(broken.text).toContain("failed its build");

    // The first version of onboarding: a commit with no parent, the tree of the draft, and a
    // message of the title and the trailers.
    const onboardingFirst = await tool(bearer, "publish", {
      base: "none",
      repository: "onboarding",
      draft: "first-week",
      commit: firstWeek,
    });
    expect(onboardingFirst.refused, onboardingFirst.text).toBe(false);
    const onboardingMain = mainVersion(onboarding);
    expect(onboardingFirst.text).toBe(
      [
        `version 1 of onboarding: "your first week", main is ${onboardingMain.commit} (the squash of 1 commit of first-week)`,
        `${APP}/r/onboarding/two-columns-short/`,
      ].join("\n"),
    );
    expect(onboardingMain.parents).toEqual([]);
    expect(tree(onboarding, onboardingMain.commit)).toBe(tree(onboarding, firstWeek));
    // The cache of git is eventually consistent: right after the first publish it can still have
    // no main. The version page reads git on that miss and fills the cache.
    expect(await local.cacheGet("filled:onboarding")).not.toBeNull();
    await local.cacheDelete("ref:onboarding:refs/heads/main");
    await local.cacheDelete(`versions:onboarding:${onboardingMain.commit}`);
    await page.goto(`${APP}/projects/onboarding/history/1`);
    await expect(page.getByRole("heading", { name: /Version 1/ })).toBeVisible();
    expect(await local.cacheGet("ref:onboarding:refs/heads/main")).not.toBeNull();
    expect(await local.cacheGet(`versions:onboarding:${onboardingMain.commit}`)).not.toBeNull();
    expect(onboardingMain.message.split("\n")).toEqual([
      "your first week",
      "",
      "Draft: first-week",
      `Source: ${firstWeek}`,
      "Base: none",
      "Published-by: alice@example.com",
      expect.stringMatching(/^Aula: \d+\.\d+\.\d+/),
      `Squashed: ${firstWeek} your first week`,
    ]);
    // The draft keeps its ref, and the archive keeps the published head.
    expect(refOf(onboarding, "refs/heads/first-week")).toBe(firstWeek);
    expect(refOf(onboarding, "refs/archive/first-week/published-1")).toBe(firstWeek);
    // The squash commit has a build pipeline copied from the draft's current pipeline: same site, no Container.
    const sourcePipeline = (
      await local.d1Rows(`SELECT id, site FROM pipelines WHERE repository = 'onboarding' AND "commit" = '${firstWeek}'`)
    )[0];
    expect(sourcePipeline?.["id"]).toBe(`onboarding@${firstWeek}/build/1`);
    const copied = await local.d1Rows(
      `SELECT id, state, site, branch FROM pipelines WHERE repository = 'onboarding' AND "commit" = '${onboardingMain.commit}'`,
    );
    expect(copied).toEqual([
      {
        id: `onboarding@${onboardingMain.commit}/build/1`,
        state: "passed",
        site: sourcePipeline?.["site"],
        branch: "main",
      },
    ]);
    expect(await local.r2Has(`pipelines/onboarding@${onboardingMain.commit}/build/1.json`)).toBe(true);
    expect(await local.r2Has(`pipelines/onboarding@${onboardingMain.commit}/build/1.snapshot.json`)).toBe(true);
    expect(await local.r2Has(`pipelines/onboarding@${onboardingMain.commit}/build/1.diff.json`)).toBe(false);

    // The first version of finance.
    const financeFirst = await tool(bearer, "publish", {
      base: "none",
      repository: "finance",
      draft: "maria/two-columns",
      commit: base,
    });
    const first = mainVersion(work);
    expect(financeFirst).toEqual({
      text: [
        `version 1 of finance: "two columns", main is ${first.commit} (the squash of 1 commit of maria/two-columns)`,
        published("two-columns"),
        published("two-columns-short"),
      ].join("\n"),
      refused: false,
    });
    expect(first.parents).toEqual([]);
    expect(tree(work, first.commit)).toBe(tree(work, base));
  });

  await test.step("show gives one card for each video: its title, project, draft or published, and its link", async () => {
    const link = preview("maria/two-columns", "two-columns");
    const publishedLink = published("two-columns");
    await using chat = { page: await page.context().newPage(), [Symbol.asyncDispose]: () => chat.page.close() };
    const { view, log } = await showInHost(chat.page, bearer, [link, publishedLink]);
    const cards = view.getByRole("article");
    await expect(cards).toHaveCount(2);
    const draft = cards.nth(0);
    await expect(draft.getByRole("heading")).toHaveText("Two Columns");
    // The card shows the name of the draft and no id: no branch, no commit.
    await expect(draft.locator("p").first()).toHaveText("finance · draft two columns");
    await expect(draft).not.toContainText(base.slice(0, 7));
    const open = draft.getByRole("link", { name: "Open in the app", exact: true });
    await expect(open).toHaveAttribute("href", link);
    await expect(draft.getByRole("button", { name: "Play" })).toBeVisible();
    await open.click();
    await expect.poll(() => log.opened, { timeout: 30_000 }).toEqual([link]);

    const publishedCard = cards.nth(1);
    await expect(publishedCard.getByRole("heading")).toHaveText("Two Columns");
    await expect(publishedCard).toContainText("finance · published");
    const openPublished = publishedCard.getByRole("link", { name: "Open in the app", exact: true });
    await expect(openPublished).toHaveAttribute("href", publishedLink);
    await expect(publishedCard.getByRole("button", { name: "Play" })).toBeVisible();
    await openPublished.click();
    await expect.poll(() => log.opened, { timeout: 30_000 }).toEqual([link, publishedLink]);

    await expect(view.getByRole("button", { name: "Publish", exact: true })).toHaveCount(0);
    // With no click on Play, the card calls no tool and loads nothing.
    expect(log.calls).toEqual([]);
    expect(log.context).toEqual([]);
    expect(log.requests).toEqual([]);
    expect(log.blocked).toEqual([]);
  });

  await test.step("Play of a card plays the video in the card, from the media origin only; the code of the video calls no tool", async () => {
    const link = preview("carol/columns", "two-columns");
    const callsBeforePlay = aiCalls().length;
    const mainBefore = main();
    await using chat = { page: await page.context().newPage(), [Symbol.asyncDispose]: () => chat.page.close() };
    const { view, log } = await showInHost(chat.page, bearer, [link]);
    const card = view.getByRole("article");
    await card.getByRole("button", { name: "Play" }).click();
    // The player is a nested frame of a blob: document, with scripts only.
    const nested = card.locator("iframe");
    await expect(nested).toHaveAttribute("sandbox", "allow-scripts");
    expect(await nested.getAttribute("src")).toMatch(/^blob:/);
    const frame = card.frameLocator("iframe");
    const player = frame.locator("main");
    await expect(player).toHaveAttribute("data-build", "done", { timeout: 120_000 });
    // The person starts the sound with the play button of the player.
    await frame.locator("main .play").click();
    await expect(frame.locator("main .caption-text")).toHaveText(/\S/u, { timeout: 60_000 });
    await expect(frame.getByRole("alert")).toBeHidden();
    expect(aiCalls()).toHaveLength(callsBeforePlay);
    // The card offers the pre-narrators of the video.
    await press(frame.getByRole("button", { name: "Settings" }), frame);
    await frame.getByRole("menuitem", { name: /^Narrator/ }).click();
    await expect(frame.locator(".voices-list [data-voice]")).toHaveCount(2);
    await expect(frame.locator(".voices-list section button")).toHaveAttribute("data-voice", "cloud-aura2/pandora");
    await frame.locator(".voices-close").click();
    // The link stays.
    await card.getByRole("link", { name: "Open in the app", exact: true }).click();
    await expect.poll(() => log.opened, { timeout: 30_000 }).toEqual([link]);
    // The host got the call of watch only: the code of the video posted a call of publish to each
    // window above it, and main did not move.
    expect(log.calls.map((call) => Reflect.get(Object(call.params), "name"))).toEqual(["watch"]);
    expect(main()).toBe(mainBefore);
    // The card and its player made requests to the media origin only, with the cues of the build
    // and the music stems.
    expect(log.requests.filter((url) => !url.startsWith(`${MEDIA}/`))).toEqual([]);
    expect(log.requests.some((url) => /\/aula-cue\/[0-9a-f]{64}$/.test(url))).toBe(true);
    expect(log.requests.filter((url) => /\/[\w-]+-[0-9a-f]{8}\.wav$/.test(url)).length).toBeGreaterThan(0);
    // No voice model file, and no chunk of the code that reads it.
    expect(
      log.requests.filter((url) => url.endsWith(`/${hostedName}`) || /\/assets\/weights-[\w-]+\.js$/.test(url)),
    ).toEqual([]);
    expect(log.blocked).toEqual([]);
  });

  await test.step("show refuses a link that is not a video of the app", async () => {
    const other = "https://example.com/r/finance/two-columns/";
    const refused = await tool(bearer, "show", { links: [other] });
    expect(refused.refused).toBe(true);
    expect(refused.text).toContain(`${other} is not a link of this app`);
    const missing = await tool(bearer, "show", { links: [published("no-such-video")] });
    expect(missing.refused).toBe(true);
    expect(missing.text).toContain(`${published("no-such-video")} is no video`);
  });

  await test.step("a card of a link shows Loading… while its build runs and Error when it failed", async () => {
    const commit = "e".repeat(40);
    const at = new Date().toISOString();
    await local.d1Run(
      `INSERT INTO pipelines (id, kind, repository, branch, "commit", n, state, site, error, pushed_by, created_at, queued_at, ended_at) VALUES ('finance@${commit}/build/1', 'build', 'finance', 'waiting-draft', '${commit}', 1, 'accepted', NULL, NULL, NULL, '${at}', NULL, NULL)`,
    );
    const link = `${APP}/r/finance/@${commit}/two-columns/`;
    await using chat = { page: await page.context().newPage(), [Symbol.asyncDispose]: () => chat.page.close() };
    const { view } = await showInHost(chat.page, bearer, [link]);
    const card = view.getByRole("article");
    await card.getByRole("button", { name: "Play" }).click();
    await expect(card.getByText("Loading…", { exact: true })).toBeVisible();
    await expect(card.locator("iframe")).toHaveCount(0);
    await local.d1Run(
      `UPDATE pipelines SET state = 'failed', ended_at = '${at}' WHERE id = 'finance@${commit}/build/1'`,
    );
    await expect(card.getByText("Error", { exact: true })).toBeVisible({ timeout: 10_000 });
    await expect(card.locator("iframe")).toHaveCount(0);
    await expect(card.getByRole("link", { name: "Open in the app", exact: true })).toBeVisible();
    await local.d1Run(`DELETE FROM pipelines WHERE id = 'finance@${commit}/build/1'`);
  });

  /** The panel of a repository on the home page. */
  const section = (repository: string) => page.getByRole("listitem", { name: `Project ${repository}`, exact: true });

  /** The loads of a document in the tab: a move inside the web app is an Inertia visit, not a load. */
  let loads = 0;
  page.on("load", () => {
    loads += 1;
  });

  await test.step("a project shows its playlists", async () => {
    await page.goto(`${APP}/`);
    await expect(page.getByRole("button", { name: "alice@example.com" })).toBeVisible();
    // aula's mark is the favicon, and the home button of the top bar (its box is that of mark.svg).
    await expect(page.locator('head link[rel="icon"]')).toHaveAttribute("href", faviconHref(MARK));
    // The names of the script and the style have a hash of their content.
    await expect(page.locator('head link[rel="stylesheet"]')).toHaveAttribute("href", /^\/app\/app-[\da-f]{8}\.css$/);
    await expect(page.locator("head script[src]")).toHaveAttribute("src", /^\/app\/app-[\da-f]{8}\.js$/);
    // Cloudflare serves them with no session, and the browser keeps them for one year.
    const files = await page
      .locator('head link[rel="stylesheet"], head script[src]')
      .evaluateAll((all) => all.map((one) => one.getAttribute("href") ?? one.getAttribute("src") ?? ""));
    expect(files).toHaveLength(2);
    const folder = join(ROOT, "packages/aula-cloud/dist/public");
    const built = readdirSync(join(folder, "app"), { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name).slice(folder.length));
    expect(built).toEqual(expect.arrayContaining(files));
    const served = new Map<string, Buffer>();
    for (const file of built) {
      const answer = await fetch(`${APP}${file}`);
      served.set(file, Buffer.from(await answer.arrayBuffer()));
      expect(answer.status, file).toBe(200);
      expect(Object.fromEntries(answer.headers), file).toMatchObject({
        "cache-control": "public, max-age=31536000, immutable",
        "cross-origin-opener-policy": "same-origin",
        "cross-origin-embedder-policy": "require-corp",
        "cross-origin-resource-policy": "same-origin",
      });
    }
    expect(await wrongHashes(served)).toEqual([]);
    // The pages of the web app are asked for again each time.
    const homePage = await fetch(`${APP}/`, { headers: { Cookie: `aula-session=${session}` } });
    expect(homePage.headers.get("cache-control")).toBe("no-cache");
    await homePage.body?.cancel();
    // The browser does not keep the 404 of an unknown file, and it is not a page.
    const unknown = await fetch(`${APP}/app/app-00000000.js`);
    expect(unknown.status).toBe(404);
    expect(unknown.headers.get("cache-control")).toBeNull();
    expect(await unknown.text()).toBe("");
    const home = page.locator(".aula-top-bar").getByRole("link", { name: "Home", exact: true });
    await expect(home.locator("svg")).toHaveAttribute("viewBox", "0 0 32 32");
    const loaded = loads;
    await expect(page.getByRole("heading", { level: 1, name: "Projects", exact: true })).toBeVisible();
    // One tab gives no choice: the row of tabs shows only with code mode on.
    await expect(page.getByRole("navigation", { name: "Home tabs" })).toHaveCount(0);
    await section("finance")
      .getByRole("link", { name: /^finance/ })
      .click();
    await page.waitForURL(`${APP}/projects/finance`);
    // The repository of finance is one playlist of two videos, and its main is published.
    await expect(page.getByRole("heading", { level: 2, name: "Finance", exact: true })).toBeVisible();
    const series = page.getByRole("region", { name: "Finance", exact: true });
    await expect(series.getByRole("link", { name: /Two Columns(?! Short)/ })).toHaveAttribute(
      "href",
      published("two-columns"),
    );
    await expect(page.getByRole("main")).toContainText("1 playlist · 2 videos");
    expect(loads).toBe(loaded);
    // The reads of the git views need a session: a request with no session gets 401.
    expect((await fetch(`${APP}/api/artifacts/namespaces/default/repos`)).status).toBe(401);
  });

  await test.step("a new person sees no Code tab, Builds tab or code diff until they turn on code mode", async () => {
    const tabs = page.getByRole("navigation", { name: "Project tabs" });
    await expect(tabs.getByRole("link", { name: "Code", exact: true })).toHaveCount(0);
    await expect(tabs.getByRole("link", { name: "Builds", exact: true })).toHaveCount(0);
    await expect(tabs.getByRole("link", { name: "Deployments", exact: true })).toHaveCount(0);
    await expect(tabs.getByRole("link", { name: "Drafts", exact: true })).toBeVisible();
    await page.goto(`${APP}/projects/finance/drafts/bob/columns`);
    await expect(page.getByRole("region", { name: "Code diff" })).toHaveCount(0);
    await expect(page.getByText("check passed")).toHaveCount(0);
    // Changes is the first tab and the default: the diff against the base. Outside code mode the
    // page shows no commits.
    await expect(page.getByRole("tab", { name: "Changes", exact: true })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("region", { name: "Changes", exact: true })).toContainText("Two Columns by Bob");
    await expect(page.getByRole("region", { name: "Commits", exact: true })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Open player", exact: true })).toHaveCount(0);
    // The Videos tab has its own URL: each video of the newest passed build, with its thumbnail
    // (a click plays it) and its chapters, each of which plays the video from its start.
    const bobLink = preview("bob/columns", "two-columns").slice(APP.length);
    await page.getByRole("tab", { name: "Videos", exact: true }).click();
    await page.waitForURL(`${APP}/projects/finance/drafts/bob/columns?view=videos`);
    const draftVideos = page.getByRole("region", { name: "Videos", exact: true });
    await expect(page.getByRole("region", { name: "Changes", exact: true })).toHaveCount(0);
    const bobVideo = draftVideos.getByRole("listitem").filter({ hasText: "Two Columns by Bob" }).first();
    const bobWatch = bobVideo.getByRole("link", { name: "Watch Two Columns by Bob", exact: true });
    await expect(bobWatch).toHaveAttribute("href", bobLink);
    await expect(bobWatch.locator("img")).toHaveAttribute("src", /^\/stills\/finance\/two-columns-[0-9a-f]{8}\.png$/);
    const bobChapters = bobVideo.getByRole("button", { name: /^\d+ chapters?$/ });
    if ((await bobChapters.getAttribute("aria-expanded")) !== "true") await bobChapters.click();
    await expect(bobVideo.getByRole("link", { name: /A bank in two columns/ })).toHaveAttribute(
      "href",
      `${bobLink}?t=0`,
    );
    await page.reload();
    await expect(page.getByRole("tab", { name: "Videos", exact: true })).toHaveAttribute("aria-selected", "true");
    await page.goto(`${APP}/projects/finance/drafts/bob/columns`);
    const bob = commits["bob/columns"] ?? "";
    // A writer publishes or closes an open draft: no approval step.
    await expect(page.getByText("Open", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Publish", exact: true })).toBeEnabled();
    // Kumo's primary button ends its gradient on aula's accent, and its white text is 4.5:1 or
    // more on the top and the bottom of the gradient, at rest and on hover (ADR 37).
    const publish = page.getByRole("button", { name: "Publish", exact: true });
    await expectWhiteText(publish, "--aula-accent");
    await expect(page.getByRole("button", { name: "Close", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Approve" })).toHaveCount(0);
    // A failed draft has no error details outside code mode: its banner links to the page of its
    // newest build, with the failed step and its error text, and Publish is disabled.
    await page.goto(`${APP}/projects/finance/drafts/broken`);
    await expect(page.getByRole("region", { name: "Errors" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Publish", exact: true })).toBeDisabled();
    const brokenCommit = commits["broken"] ?? "";
    const error = page.getByRole("link", { name: "The newest build failed", exact: true });
    await expect(error).toHaveAttribute("href", `/repositories/finance/pipelines/${brokenCommit}/build/1`);
    const visits = loads;
    await error.click();
    await page.waitForURL(`${APP}/repositories/finance/pipelines/${brokenCommit}/build/1`);
    expect(loads).toBe(visits);
    // Outside code mode a build is one item: its draft, its state, its failed step, its errors and one
    // Retry, with no steps and no id.
    await expect(page.locator("pre")).toContainText("a broken chapter");
    await expect(page.getByRole("button", { name: "Retry", exact: true })).toBeEnabled();
    await expect(page.getByRole("region", { name: "Pipeline steps" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^Run from/ })).toHaveCount(0);
    await expect(page.locator("dl")).toHaveText(/^Failed step\s*site$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Build of broken");
    await expect(page.getByRole("main")).not.toContainText(brokenCommit.slice(0, 7));
    await expect(page.getByRole("main")).not.toContainText("/build/1");
    // The page of a draft shows its name, its author and its time: no branch and no commit.
    await page.goto(`${APP}/projects/finance/drafts/maria/two-columns`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("two columns");
    await expect(page.getByRole("region", { name: "Changes", exact: true })).toBeVisible();
    await expect(page.getByRole("main")).not.toContainText("maria/two-columns");
    await expect(page.getByRole("main")).not.toContainText(base.slice(0, 7));
    await expect(page.getByRole("main")).not.toContainText("/build/1");
    // The commit page of the failed draft has the same Error link.
    await page.goto(`${APP}/projects/finance/commit/${brokenCommit}`);
    const commitError = page.getByRole("link", { name: "Error", exact: true });
    await expect(commitError).toHaveAttribute("href", `/repositories/finance/pipelines/${brokenCommit}/build/1`);
    await commitError.click();
    await page.waitForURL(`${APP}/repositories/finance/pipelines/${brokenCommit}/build/1`);
    await expect(page.locator("pre")).toContainText("a broken chapter");
    // The Drafts page is one table: each draft has its name and its state, and no id and no button.
    await page.goto(`${APP}/projects/finance/drafts`);
    await expect(page.getByRole("columnheader")).toHaveText(["Draft", "Updated"]);
    await expect(page.getByRole("table")).not.toContainText("maria/two-columns");
    await expect(page.getByRole("heading", { name: /Drafts of/ })).toHaveCount(0);
    await expect(page.getByRole("navigation", { name: "Draft states" })).toHaveCount(0);
    const bobRow = page.getByRole("row").filter({ hasText: "bob/columns" });
    await expect(bobRow).toContainText("bob/columns");
    await expect(bobRow.getByRole("img", { name: "Open, ready" })).toBeVisible();
    await expect(bobRow.getByRole("link", { name: "Open player", exact: true })).toHaveCount(0);
    await expect(bobRow.getByRole("button")).toHaveCount(0);
    const brokenRow = page.getByRole("row").filter({ hasText: "broken" });
    await expect(brokenRow.getByRole("img", { name: "Open, build failed" })).toBeVisible();
    await bobRow.click();
    await page.waitForURL(`${APP}/projects/finance/drafts/bob/columns`);
    await page.goto(`${APP}/projects/finance/commit/${bob}`);
    // The top bar of a commit shows the name of the project, with code mode off and on.
    const barName = page.locator('.aula-top-bar [aria-current="true"]');
    await expect(barName).toHaveText("finance");
    // The name of the draft is a link to the draft page.
    await expect(page.getByRole("main").getByRole("link", { name: "bob/columns", exact: true })).toHaveAttribute(
      "href",
      "/projects/finance/drafts/bob/columns",
    );
    await expect(page.getByRole("region", { name: "Code diff" })).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Pipelines" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Open video", exact: true })).toHaveAttribute(
      "href",
      preview("bob/columns", "two-columns"),
    );

    // The profile menu shows who is signed in, with code mode off. The arrow keys move between
    // its items, and Escape closes it and gives the focus back to its button.
    const profile = page.getByRole("button", { name: "alice@example.com" });
    await profile.focus();
    await page.keyboard.press("Enter");
    const menu = page.getByRole("menu", { name: "Profile" });
    await expect(menu).toContainText("alice@example.com");
    // Code mode is a menu item that holds a switch.
    const codeMode = menu.getByRole("menuitem", { name: "Code mode" });
    await expect(codeMode.getByRole("switch", { name: "Code mode" })).toHaveAttribute("aria-checked", "false");
    const about = menu.getByRole("menuitem", { name: "About" });
    const signOut = menu.getByRole("menuitem", { name: "Sign out" });
    await expect(codeMode).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(about).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(signOut).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ArrowUp");
    await expect(codeMode).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await expect(profile).toBeFocused();

    // About shows the version of @beff/aula-cloud. The build of the test has no commit, so there is
    // no link. Escape closes the dialog and gives the focus back to the profile button.
    await profile.click();
    await about.click();
    const dialog = page.getByRole("dialog", { name: "About" });
    const release: unknown = JSON.parse(await readFile(join(ROOT, "packages/aula-cloud/package.json"), "utf8"));
    await expect(
      dialog.getByText(`aula-cloud ${String(Reflect.get(Object(release), "version"))}`, { exact: true }),
    ).toBeVisible();
    await expect(dialog.getByRole("link")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(profile).toBeFocused();
    await profile.click();

    // Turning it on saves the preference, and an Inertia visit gives the page its new props with
    // the menu open: the code diff is there, and the document did not load again.
    const loaded = loads;
    await codeMode.getByRole("switch").click();
    await expect(page.getByRole("region", { name: "Code diff" })).toBeVisible();
    await expect(codeMode.getByRole("switch")).toHaveAttribute("aria-checked", "true");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("region", { name: "Pipelines", exact: true })).toBeVisible();
    await expect(barName).toHaveText("finance");

    // The project page now has the Code, Builds and Deployments tabs too. The project in the
    // options menu and the home link of the top bar are Inertia visits.
    const bar = page.locator(".aula-top-bar");
    await bar.getByRole("button", { name: "Options" }).click();
    await page.getByRole("menu", { name: "Options" }).getByRole("menuitem").first().click();
    await page.waitForURL(`${APP}/projects/finance`);
    await expect(tabs.getByRole("link", { name: "Code", exact: true })).toBeVisible();
    await expect(tabs.getByRole("link", { name: "Builds", exact: true })).toBeVisible();
    await expect(tabs.getByRole("link", { name: "Deployments", exact: true })).toBeVisible();
    await bar.getByRole("link", { name: "Home", exact: true }).click();
    await page.waitForURL(`${APP}/`);
    const homeTabs = page.getByRole("navigation", { name: "Home tabs" });
    await expect(homeTabs.getByRole("link", { name: "Projects", exact: true })).toHaveAttribute("aria-current", "page");
    await expect(homeTabs.getByRole("link", { name: "Builds", exact: true })).toBeVisible();
    await expect(homeTabs.getByRole("link", { name: "Deployments", exact: true })).toBeVisible();
    expect(loads).toBe(loaded);
  });

  await test.step("a published draft keeps its ref; a new push opens it again, and the next publish squashes only what is new", async () => {
    // The Drafts page lists every draft, in code mode with its id. The published draft is there, and the
    // archive keeps its head.
    await page.goto(`${APP}/projects/finance/drafts`);
    await expect(page.getByRole("columnheader")).toHaveText(["Draft", "Id", "Updated"]);
    await expect(
      page.getByRole("row").filter({ hasText: "maria/two-columns" }).getByRole("img", { name: "Published" }),
    ).toBeVisible();
    expect(refOf(work, "refs/heads/maria/two-columns")).toBe(base);
    expect(refOf(work, "refs/archive/maria/two-columns/published-1")).toBe(base);
    expect(await listed("finance", "maria/two-columns")).toBe("");
    // A plain push of a new commit goes through the guard, and opens the draft again. It changes
    // one cue: its build calls the model for that cue only.
    gitOk(work, "switch", "maria/two-columns");
    const calls = aiCalls().length;
    await edit(CHAPTER, "say`the gap between them is equity.`", "say`the gap between them is the equity.`");
    await writeFile(join(work, "review.txt"), "a newer version\n");
    gitOk(work, "add", "review.txt", CHAPTER);
    gitOk(work, "commit", "-m", "a newer version");
    gitOk(work, "push", "origin", "maria/two-columns");
    const newer = gitOk(work, "rev-parse", "HEAD");
    // The draft page shows its banner while the build runs, with Publish disabled, and reloads its
    // data until the build passes. The site of the draft lists its videos.
    await page.goto(`${APP}/projects/finance/drafts/maria/two-columns`);
    const building = page.getByRole("link", { name: "Building the newest push", exact: true });
    await expect(building).toBeVisible();
    await expect(page.getByRole("button", { name: "Publish", exact: true })).toBeDisabled();
    await expect(building).toHaveCount(0, { timeout: 180_000 });
    await expect(page.getByRole("button", { name: "Publish", exact: true })).toBeEnabled();
    const newerSite = `${APP}/r/finance/@${newer}/`;
    await page.goto(newerSite);
    await expect(page.locator("iframe")).toBeVisible();
    const draftSite = page.frameLocator("iframe");
    await expect(draftSite.getByRole("link", { name: /Two Columns(?! Short)/ })).toBeVisible();
    await expect(draftSite.getByRole("link", { name: /Two Columns Short/ })).toBeVisible();
    await expect
      .poll(
        async () => {
          const line = (await listed("finance", "maria/two-columns")).split("\n")[0] ?? "";
          return line.includes(": building") ? "" : line;
        },
        { timeout: 180_000, intervals: [2000] },
      )
      .toContain(`@${newer}: `);
    const made = aiCalls().slice(calls);
    expect(made.length).toBeGreaterThan(0);
    expect(made.filter(({ text }) => !text.includes("the gap between them is the equity."))).toEqual([]);
    const previous = main();
    expect(await listed("finance", "maria/two-columns")).toContain(`base ${previous}`);
    const second = await tool(bearer, "publish", {
      repository: "finance",
      draft: "maria/two-columns",
      commit: newer,
      base: previous,
    });
    expect(second.refused, second.text).toBe(false);
    const secondVersion = mainVersion(work);
    expect(second.text.split("\n")[0]).toBe(
      `version 2 of finance: "two columns", main is ${secondVersion.commit} (the squash of 1 commit of maria/two-columns)`,
    );
    expect(secondVersion.parents).toEqual([previous]);
    expect(tree(work, secondVersion.commit)).toBe(tree(work, newer));
    const lines = secondVersion.message.split("\n");
    expect(lines).toContain(`Source: ${newer}`);
    expect(lines).toContain(`Base: ${previous}`);
    expect(lines.filter((line) => line.startsWith("Squashed: "))).toEqual([`Squashed: ${newer} a newer version`]);
    expect(refOf(work, "refs/archive/maria/two-columns/published-2")).toBe(newer);
    // Nothing new: a publish of the same commit again is refused.
    const again = await tool(bearer, "publish", {
      repository: "finance",
      draft: "maria/two-columns",
      commit: newer,
      base: secondVersion.commit,
    });
    expect(again.refused).toBe(true);
    expect(again.text).toContain("has nothing new to publish");
  });

  await test.step("builds list the builds, and the History tab lists the versions with who published them", async () => {
    const broken = commits["broken"] ?? "";
    await page.goto(`${APP}/builds`);
    await expect(page.getByRole("columnheader")).toHaveText(["State", "Project", "Draft", "Commit", "Time"]);
    const passedRow = page
      .getByRole("row")
      .filter({ hasText: base.slice(0, 7) })
      .filter({ hasText: "finance" });
    await expect(passedRow).toContainText("passed");
    await expect(passedRow).toContainText("finance");
    await expect(passedRow).toContainText("maria/two-columns");
    await expect(passedRow.getByRole("link", { name: base.slice(0, 7) })).toHaveAttribute(
      "href",
      `/repositories/finance/pipelines/${base}/build/1`,
    );
    const failedRow = page.getByRole("row").filter({ hasText: broken.slice(0, 7) });
    await expect(failedRow).toContainText("failed");
    await expect(failedRow).not.toContainText("aula build");

    // In code mode, the page of a failing build shows its step and its errors from R2, and each
    // step of the pipeline with its state, its time and a "Run from" button.
    await failedRow.getByRole("link", { name: broken.slice(0, 7) }).click();
    await page.waitForURL(`${APP}/repositories/finance/pipelines/${broken}/build/1`);
    await expect(page.getByText("failed", { exact: true }).first()).toBeVisible();
    await expect(page.locator("dl").getByText("site", { exact: true })).toBeVisible();
    await expect(page.locator("pre")).toContainText("a broken chapter");
    const pipelineSteps = page.getByRole("region", { name: "Pipeline steps" });
    await expect(pipelineSteps).toContainText(/site\s*failed\s*\d+ s/);
    await expect(pipelineSteps.getByRole("button", { name: "Run from site" })).toBeEnabled();
    await expect(pipelineSteps.getByRole("button", { name: "Run from narration" })).toBeDisabled();
    await expect(page.locator("dl").getByRole("link", { name: "finance", exact: true })).toHaveAttribute(
      "href",
      "/projects/finance",
    );

    // A passed build links to its videos.
    await page.goto(`${APP}/repositories/finance/pipelines/${base}/build/1`);
    await expect(page.getByRole("link", { name: "Two Columns", exact: true })).toHaveAttribute(
      "href",
      preview("maria/two-columns", "two-columns").slice(APP.length),
    );

    // At 375 px the top bar of a build page is one line, with the name of the project. Its options
    // button opens a sheet that goes to the project, and then to another project.
    const desktop = page.viewportSize();
    await page.setViewportSize({ width: 375, height: 740 });
    const bar = page.locator(".aula-top-bar");
    expect((await bar.boundingBox())?.height).toBeLessThanOrEqual(49);
    await expect(bar.locator('[aria-current="true"]')).toHaveText("finance");
    await bar.getByRole("button", { name: "Options" }).click();
    await page
      .getByRole("dialog", { name: "Options" })
      .getByRole("link", { name: /^finance/ })
      .click();
    await page.waitForURL(`${APP}/projects/finance`);
    await bar.getByRole("button", { name: "Options" }).click();
    await page.getByRole("dialog", { name: "Options" }).getByRole("link", { name: "onboarding", exact: true }).click();
    await page.waitForURL(`${APP}/projects/onboarding`);
    if (desktop != null) await page.setViewportSize(desktop);

    // The History tab: each version, newest first, with its title and who published it.
    await page.getByRole("navigation", { name: "Project tabs" }).getByRole("link", { name: "History" }).click();
    await page.waitForURL(`${APP}/projects/onboarding/history`);
    const versions = page.getByRole("list", { name: "Versions" }).getByRole("listitem");
    await expect(versions).toHaveCount(1);
    await expect(versions.first()).toContainText("Version 1 · your first week");
    await expect(versions.first()).toContainText("alice@example.com published it");

    // The Deployments page lists the build pipelines of main (the publishes), newest first, with the
    // draft of the version; a row opens its pipeline page.
    await page.goto(`${APP}/deployments`);
    await expect(page.getByRole("columnheader")).toHaveText(["State", "Project", "Draft", "Commit", "Time"]);
    const deployment = page
      .getByRole("row")
      .filter({ hasText: "finance" })
      .filter({ hasText: "maria/two-columns" })
      .first();
    await expect(deployment).toContainText("passed");
    const deploymentCommit = deployment.getByRole("link");
    const deploymentHref = await deploymentCommit.getAttribute("href");
    expect(deploymentHref).toMatch(/^\/repositories\/finance\/pipelines\/[0-9a-f]{40}\/build\/1$/);
    await deploymentCommit.click();
    await page.waitForURL(`${APP}${deploymentHref ?? ""}`);
    await expect(page.getByText("passed", { exact: true }).first()).toBeVisible();
    const financeDeployments = await fetch(`${APP}/projects/finance/deployments`, {
      headers: { Cookie: `aula-session=${session}` },
    });
    expect(financeDeployments.status).toBe(200);
    expect(await financeDeployments.text()).toContain('"project":"finance"');
  });

  await test.step("a build stopped in the middle is retried in the web app, passes, and the commit page lists both pipelines", async () => {
    const carol = commits["carol/columns"] ?? "";
    const before = await local.d1Rows(
      `SELECT id, state, site FROM pipelines WHERE repository = 'finance' AND "commit" = '${carol}' ORDER BY n`,
    );
    expect(before).toEqual([{ id: `finance@${carol}/build/1`, state: "passed", site: expect.any(String) }]);
    const frameBefore = await frameUrlOf(preview("carol/columns", "two-columns"), session);
    const siteBefore = /\/s\/([a-z2-7]+)\//.exec(frameBefore)?.[1] ?? "";
    expect(siteBefore).toBe(String(before[0]?.site));
    const requestsBefore = cloud.host.requests.length;
    const playersBefore = storedPlayers().length;
    const callsBefore = aiCalls().length;
    // The build 1 stopped in the middle: its Container went away during aula build. Its state is
    // `stopped`, with no site; the commit has no links until a pipeline passes.
    const stoppedAt = new Date().toISOString();
    await local.d1Run(
      `UPDATE pipelines SET state = 'stopped', site = NULL, error = 'the build failed: the Container stopped', ended_at = '${stoppedAt}' WHERE id = 'finance@${carol}/build/1'`,
    );
    const stoppedPage = await writerHtml(session, `/repositories/finance/pipelines/${carol}/build/1`);
    expect(stoppedPage).toContain('"state":"stopped"');
    expect(stoppedPage).toContain("the build failed: the Container stopped");
    // Retry on the pipeline page starts a new pipeline of the same input and shows its page.
    await page.goto(`${APP}/repositories/finance/pipelines/${carol}/build/1`);
    const retryButton = page.getByRole("button", { name: "Retry", exact: true });
    await expect(retryButton).toBeEnabled();
    await retryButton.click();
    await page.waitForURL(`${APP}/repositories/finance/pipelines/${carol}/build/2`, { timeout: 180_000 });
    await expect(page.getByText("passed", { exact: true }).first()).toBeVisible();
    const after = await local.d1Rows(
      `SELECT id, n, state, site FROM pipelines WHERE repository = 'finance' AND "commit" = '${carol}' ORDER BY n`,
    );
    expect(after.map(({ id, n, state }) => ({ id, n, state }))).toEqual([
      { id: `finance@${carol}/build/1`, n: 1, state: "stopped" },
      { id: `finance@${carol}/build/2`, n: 2, state: "passed" },
    ]);
    expect(after[0]?.["site"]).toBeNull();
    expect(after[1]?.site).not.toBe(siteBefore);
    expect(await local.r2Has(`pipelines/finance@${carol}/build/2.json`)).toBe(true);
    expect(await local.r2Has(`pipelines/finance@${carol}/build/2.snapshot.json`)).toBe(true);
    expect(await local.r2Has(`pipelines/finance@${carol}/build/2.diff.json`)).toBe(false);
    // The new pipeline wrote only the objects that R2 did not have.
    expect(cloud.host.requests.length).toBe(requestsBefore);
    expect(storedPlayers().length).toBe(playersBefore);
    expect(aiCalls().length).toBe(callsBefore);
    const frameAfter = await frameUrlOf(preview("carol/columns", "two-columns"), session);
    expect(/\/s\/([a-z2-7]+)\//.exec(frameAfter)?.[1]).toBe(String(after[1]?.site));
    const listLine = await listed("finance", "carol/columns");
    expect(listLine).toContain(`@${carol}: ${preview("carol/columns", "two-columns")}`);
    expect(listLine).toContain(`build 1 stopped: the build failed: the Container stopped (finance@${carol}/build/1)`);
    // The commit page lists both pipelines, newest first, and passed pipelines can be retried.
    await page.goto(`${APP}/projects/finance/commit/${carol}`);
    const pipelines = page.getByRole("region", { name: "Pipelines" });
    await expect(pipelines).toContainText(`finance@${carol}/build/1`);
    await expect(pipelines).toContainText(`finance@${carol}/build/2`);
    await expect(pipelines).toContainText("stopped");
    await expect(pipelines).toContainText("passed");
    await expect(pipelines.getByRole("button", { name: "Retry", exact: true })).toBeEnabled();
  });

  await test.step("a retry by the MCP tool or the web app is refused while a newer pipeline of the same input is not ended", async () => {
    const carol = commits["carol/columns"] ?? "";
    // A retry of an input whose newest pipeline is not ended is refused, and the buttons are
    // disabled. A request with no session goes to the sign-in page.
    const at = new Date().toISOString();
    await local.d1Run(
      `INSERT INTO pipelines (id, kind, repository, branch, "commit", n, state, site, error, pushed_by, created_at, queued_at, ended_at) VALUES ('finance@${carol}/build/3', 'build', 'finance', 'carol/columns', '${carol}', 3, 'accepted', NULL, NULL, NULL, '${at}', NULL, NULL)`,
    );
    for (const pipelineState of ["accepted", "running"]) {
      await local.d1Run(`UPDATE pipelines SET state = '${pipelineState}' WHERE id = 'finance@${carol}/build/3'`);
      const refused = await tool(bearer, "retry", { pipeline: `finance@${carol}/build/2` });
      expect(refused.refused, refused.text).toBe(true);
      expect(refused.text).toContain(`a pipeline that is not ended (build 3 is ${pipelineState})`);
    }
    const retry = { project: "finance", commit: carol, kind: "build", n: 2, redirect: "pipeline" };
    const webRefused = await actionAs(session, "/actions/pipeline/retry", "POST", retry);
    expect(webRefused.status).toBe(409);
    expect(await webRefused.text()).toContain("this build cannot run again now: load its page again");
    const signedOut = await actionAs(null, "/actions/pipeline/retry", "POST", retry);
    expect(signedOut.status).toBe(302);
    expect(signedOut.headers.get("location")).toContain("/login?next=");
    await page.goto(`${APP}/projects/finance/commit/${carol}`);
    await expect(
      page.getByRole("region", { name: "Pipelines" }).getByRole("button", { name: "Retry", exact: true }),
    ).toBeDisabled();
    await page.goto(`${APP}/repositories/finance/pipelines/${carol}/build/2`);
    await expect(page.getByRole("button", { name: "Retry", exact: true })).toBeDisabled();
    await local.d1Run(`DELETE FROM pipelines WHERE id = 'finance@${carol}/build/3'`);
  });

  await test.step("a signed-in preview link stays on the app, has the top bar, and its grant works once", async () => {
    const link = preview("bob/columns", "two-columns");
    await page.goto(link);
    expect(page.url()).toBe(link);
    await plays(page);
    const bar = page.locator(".aula-top-bar");
    await expect(bar).toBeVisible();
    await expect(bar.getByRole("button", { name: "alice@example.com" })).toBeVisible();
    await expect(page.frameLocator("iframe").locator(".aula-top-bar")).toHaveCount(0);
    await expect(bar.getByRole("link", { name: "Home", exact: true })).toHaveAttribute("href", "/");
    await expect(bar.locator('[aria-current="true"]')).toHaveText("Two Columns by Bob");
    // With code mode on, the menu is the same: the project, the draft, then the video.
    await bar.getByRole("button", { name: "Options" }).click();
    const path = page.getByRole("menu", { name: "Options" }).getByRole("menuitem");
    await expect(path.nth(0)).toHaveAttribute("href", "/projects/finance");
    await expect(path.nth(1)).toHaveAttribute("href", "/projects/finance/drafts/bob/columns");
    await expect(path.nth(2)).toHaveAttribute("aria-current", "true");
    await page.keyboard.press("Escape");
    // The frame's grant is in its URL once; the media origin redirects to the same URL without it.
    const frame = await page.locator("iframe").getAttribute("src");
    if (frame == null) throw new Error("the video page has no frame");
    expect(frame).toMatch(new RegExp(`^${MEDIA}/s/[a-z2-7]+/two-columns/\\?grant=`));
    const player = page.frames().find((one) => one.url().includes("/s/"));
    expect(player?.url()).toMatch(new RegExp(`^${MEDIA}/s/[a-z2-7]+/two-columns/$`));
    // Opening the frame URL with the same grant a second time is refused.
    const replay = await fetch(frame, { redirect: "manual" });
    expect(replay.status).toBe(403);
    await bar.getByRole("button", { name: "Options" }).click();
    await path.nth(0).click();
    await page.waitForURL(`${APP}/projects/finance`);
  });

  await test.step("the home page creates a project, and lists the published videos of each repository", async () => {
    await page.goto(`${APP}/`);
    await page.getByRole("button", { name: "New project", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "New project" });
    const name = dialog.getByRole("textbox", { name: "Name", exact: true });
    const address = dialog.getByRole("textbox", { name: "Address", exact: true });
    const create = dialog.getByRole("button", { name: "Create project" });
    // The address follows the name until the person edits it.
    await name.fill("Segurança: training");
    await expect(dialog.getByText(`${new URL(APP).host}/projects/seguranca-training`)).toBeVisible();
    await expect(address).toHaveCount(0);
    // An address that is used opens its field with the message.
    await name.fill("Finance");
    await create.click();
    await expect(address).toHaveAccessibleDescription("Another project has this address. Change it.");
    await expect(address).toBeFocused();
    await expect(address).toHaveValue("finance");
    await address.fill("");
    await create.click();
    await expect(address).toHaveAccessibleDescription("Type an address with 1 to 63 letters, digits and hyphens.");
    await address.fill("Safety");
    await name.fill("Safety training");
    await expect(address).toHaveValue("safety");
    await create.click();
    await page.waitForURL(`${APP}/projects/safety`);
    // The page of the new project: the focus is on its title, and it has the two steps to a video.
    const heading = page.getByRole("heading", { level: 1, name: "Safety training", exact: true });
    await expect(heading).toBeVisible();
    await expect(heading).toBeFocused();
    await expect(page.locator(".aula-top-bar").locator('[aria-current="true"]')).toHaveText("Safety training");
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin: APP });
    for (const [step, button, text] of [
      ["1. Connect Claude", "Copy the address", `${APP}/mcp`],
      [
        "2. Ask for a video",
        "Copy the sentence",
        "Make a video about strong passwords in the project “Safety training”.",
      ],
    ] as const) {
      const item = page.getByRole("listitem").filter({ has: page.getByRole("heading", { level: 2, name: step }) });
      await expect(item.getByText(text, { exact: true })).toBeVisible();
      await item.getByRole("button", { name: button }).click();
      await expect(item.getByRole("button", { name: "Copied" })).toBeVisible();
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(text);
    }
    expect((await tool(bearer, "list", {})).text).toContain("Safety training (safety): no version yet");
    const noName = await actionAs(session, "/actions/project/create", "POST", { repository: "nameless", name: " " });
    expect(await noName.text()).toContain("Type a name.");

    await page.goto(`${APP}/`);
    const finance = section("finance");
    await expect(finance.getByRole("link", { name: videoCard("Two Columns") })).toHaveAttribute(
      "href",
      published("two-columns"),
    );
    await expect(finance.getByRole("link", { name: videoCard("Two Columns Short") })).toHaveAttribute(
      "href",
      published("two-columns-short"),
    );
    const firstWeekLink = section("onboarding").getByRole("link", { name: videoCard("Your First Week") });
    await expect(firstWeekLink).toHaveAttribute("href", `${APP}/r/onboarding/two-columns-short/`);
    await expect(section("finance")).toContainText("2 videos");
    await expect(section("onboarding")).toContainText("1 video");
    await expect(section("Safety training")).toContainText("Nothing is published yet");
    const thumb = finance.getByRole("link", { name: videoCard("Two Columns") }).locator("img");
    await expect(thumb).toBeVisible();
    expect(await thumb.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true);
    // The name of a picture has the hash of its bytes, so the browser keeps it. It needs a session.
    const still = (await thumb.getAttribute("src")) ?? "";
    const picture = await readStill(still, `aula-session=${session}`);
    expect(picture.status).toBe(200);
    expect(picture.headers.get("content-type")).toBe("image/png");
    expect(picture.headers.get("cache-control")).toBe("private, max-age=31536000, immutable");
    const stillHash = createHash("sha256")
      .update(new Uint8Array(await picture.arrayBuffer()))
      .digest("hex")
      .slice(0, 8);
    expect(still).toBe(`/stills/finance/two-columns-${stillHash}.png`);
    const wrongHash = stillHash === "00000000" ? "11111111" : "00000000";
    expect((await readStill(still.replace(stillHash, wrongHash), `aula-session=${session}`)).status).toBe(404);
    expect((await readStill(still, "")).status).toBe(302);

    // Rename in the menu of the project changes its name on the page that shows it. Its ID and its
    // links stay.
    await page.getByRole("button", { name: "More about Safety training" }).click();
    await page.getByRole("menuitem", { name: "Rename" }).click();
    const rename = page.getByRole("dialog", { name: "Rename Safety training" });
    // On a desktop the dialog is a box, not a sheet as wide as the window.
    expect((await rename.boundingBox())?.width).toBeLessThan(500);
    await rename.getByRole("textbox", { name: "Name" }).fill("Safety 2027");
    await rename.getByRole("button", { name: "Rename" }).click();
    await expect(rename).toBeHidden();
    await expect(section("Safety training")).toHaveCount(0);
    expect(page.url()).toBe(`${APP}/`);
    await expect(section("Safety 2027").getByRole("link", { name: "Safety 2027", exact: true })).toHaveAttribute(
      "href",
      "/projects/safety",
    );
    expect((await tool(bearer, "list", {})).text).toContain("Safety 2027 (safety): no version yet");

    // A page that throws in its render stops the web app with the error screen of the player and
    // its bug report (#2266). Here the home page gets the component of another page: the check of
    // its props (`resolve` of aula-inertia) refuses them.
    await page.route(`${APP}/`, async (route) => {
      const answer = await route.fetch();
      const body = (await answer.text()).replace('"component":"Videos"', '"component":"Pipeline"');
      await route.fulfill({ response: answer, body });
    });
    await page.goto(`${APP}/`);
    await page.unroute(`${APP}/`);
    const crash = page.getByRole("alert");
    await expect(crash).toContainText("The app stopped because of an error.");
    const message = (await crash.locator(".message").textContent()) ?? "";
    expect(message).toMatch(/^the page Pipeline got props that are not of its type: /);
    await crash.getByRole("button", { name: "Copy a bug report" }).click();
    await expect(crash.getByRole("button", { name: "Copied" })).toBeVisible();
    const report = await page.evaluate(() => navigator.clipboard.readText());
    expect(report).toMatch(/^## aula bug report\n\n- aula-cloud: \d+\.\d+\.\d+\n/);
    expect(report).toContain(`- page: ${APP}/\n`);
    expect(report).toContain(`\`\`\`text\n${message}\n`);
  });

  await test.step("a visit whose page data misses a prop shows the error screen with the page and the prop", async () => {
    // The Worker sends the Drafts page without its `branches`: the parser of the page in `cloudApp`
    // refuses the props, and the web app stops with the error screen, not a crash deep in React.
    await page.goto(`${APP}/projects/finance`);
    await page.route(`${APP}/projects/finance/drafts`, async (route) => {
      const answer = await route.fetch();
      const data: unknown = await answer.json();
      const props = Object.entries(Object(Reflect.get(Object(data), "props")));
      const broken = Object.fromEntries(props.filter(([name]) => name !== "branches"));
      await route.fulfill({ response: answer, json: { ...Object(data), props: broken } });
    });
    await page.getByRole("navigation", { name: "Project tabs" }).getByRole("link", { name: "Drafts" }).click();
    const crash = page.getByRole("alert");
    await expect(crash).toContainText("The app stopped because of an error.");
    await expect(crash.locator(".message")).toContainText("the page Branches got props that are not of its type");
    await expect(crash.locator(".message")).toContainText("(branches) expected array");
    await page.unroute(`${APP}/projects/finance/drafts`);
  });

  await test.step("an error answer to an Inertia visit is a page of the app, not plain text", async () => {
    // A page of the app that answers 404 to an Inertia visit gives the Error page, in the shell
    // with the top bar and the same status, not plain text that Inertia shows in a modal.
    await page.goto(`${APP}/projects/safety`);
    const archived = await actionAs(session, "/actions/project/archive", "POST", { repository: "safety" });
    expect(archived.status).toBe(303);
    const loaded = loads;
    const answer = page.waitForResponse((response) => response.url() === `${APP}/projects/safety/drafts`);
    await page.getByRole("navigation", { name: "Project tabs" }).getByRole("link", { name: "Drafts" }).click();
    expect((await answer).status()).toBe(404);
    await page.waitForURL(`${APP}/projects/safety/drafts`);
    const bar = page.locator(".aula-top-bar");
    await expect(bar).toBeVisible();
    await expect(bar).toContainText("Error");
    await expect(bar.getByRole("button", { name: "alice@example.com" })).toBeVisible();
    await expect(page.getByRole("main").getByRole("heading", { name: "Error 404" })).toBeVisible();
    await expect(page.getByRole("main")).toContainText("there is no repository safety");
    await expect(page.locator("dialog#inertia-error-dialog")).toHaveCount(0);
    expect(loads).toBe(loaded);
    // A request that is not an Inertia visit keeps the plain text answer.
    const plain = await fetch(`${APP}/projects/safety`, { headers: { Cookie: `aula-session=${session}` } });
    expect(plain.status).toBe(404);
    expect(plain.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(await plain.text()).toBe("there is no repository safety");

    // An archived project has no rename, and a restored one keeps its name.
    const rename = { repository: "safety", name: "Closed", back: "/" };
    expect((await actionAs(session, "/actions/project/rename", "POST", rename)).status).toBe(404);
    await local.d1Run("DELETE FROM archived_repositories WHERE repository = 'safety'");
    expect((await tool(bearer, "list", {})).text).toContain("Safety 2027 (safety): ");
    expect((await actionAs(session, "/actions/project/archive", "POST", { repository: "safety" })).status).toBe(303);
  });

  await test.step("a push that names main is refused as a whole", async () => {
    const protectedMain = "(main is protected: push a draft, then publish)";
    const before = main();
    // A commit that main does not have, so that each push changes main. Each push is forced: git
    // sends it, and the app refuses it.
    gitOk(work, "switch", "-c", "dave/rates", base);
    await writeFile(join(work, "rates.txt"), "5%\n");
    gitOk(work, "add", ".");
    gitOk(work, "commit", "-m", "rates");
    const toMain = git(work, "push", "--force", "origin", "HEAD:main");
    expect(toMain.status).not.toBe(0);
    expect(toMain.output).toContain(`! [remote rejected] HEAD -> main ${protectedMain}`);
    const deleteMain = git(work, "push", "origin", ":main");
    expect(deleteMain.status).not.toBe(0);
    expect(deleteMain.output).toContain(`! [remote rejected] main ${protectedMain}`);
    const both = git(work, "push", "--force", "origin", "dave/rates", "HEAD:main");
    expect(both.status).not.toBe(0);
    expect(both.output).toContain("(push one draft at a time: git push origin <draft>)");
    expect(gitOk(work, "ls-remote", "origin", "refs/heads/dave/rates")).toBe("");
    expect(main()).toBe(before);
  });

  await test.step("git only grows: a force push, a deletion, a tag and other history on a taken draft branch are refused", async () => {
    const egress = commits["egress"] ?? "";
    // A force push: the draft's head is not in the history of the new commit.
    gitOk(work, "switch", "egress");
    gitOk(work, "commit", "--amend", "-m", "egress, rewritten");
    const forced = git(work, "push", "--force", "origin", "egress");
    expect(forced.status).not.toBe(0);
    expect(forced.output).toContain(`! [remote rejected] egress -> egress ${taken("egress")}`);
    // Other history on a taken name: a draft of another person with the same name.
    gitOk(work, "switch", "--orphan", "other-person");
    await writeFile(join(work, "other.txt"), "another draft\n");
    gitOk(work, "add", "other.txt");
    gitOk(work, "commit", "-m", "another draft");
    const other = git(work, "push", "--force", "origin", "HEAD:refs/heads/portuguese");
    expect(other.status).not.toBe(0);
    expect(other.output).toContain(`! [remote rejected] HEAD -> portuguese ${taken("portuguese")}`);
    gitOk(work, "switch", "-f", "maria/two-columns");
    // A deletion, and a ref that is not a draft.
    const deleted = git(work, "push", "origin", ":egress");
    expect(deleted.status).not.toBe(0);
    expect(deleted.output).toContain("! [remote rejected] egress (a draft is never deleted: close it in the app)");
    const tag = git(work, "push", "origin", "HEAD:refs/tags/v1");
    expect(tag.status).not.toBe(0);
    expect(tag.output).toContain("(push a draft: a ref of refs/heads/)");
    expect(refOf(work, "refs/heads/egress")).toBe(egress);
    expect(refOf(work, "refs/heads/portuguese")).toBe(commits["portuguese"] ?? "");
    expect(refOf(work, "refs/tags/v1")).toBe("");
    gitOk(work, "switch", "-c", "erin/one", base);
    await writeFile(join(work, "erin.txt"), "erin\n");
    gitOk(work, "add", ".");
    gitOk(work, "commit", "-m", "erin");
    gitOk(work, "switch", "-c", "erin/two", base);
    await writeFile(join(work, "erin-two.txt"), "erin two\n");
    gitOk(work, "add", ".");
    gitOk(work, "commit", "-m", "erin two");
    const two = git(work, "push", "origin", "erin/one", "erin/two");
    expect(two.status).not.toBe(0);
    expect(two.output).toContain("(push one draft at a time: git push origin <draft>)");
    expect(gitOk(work, "ls-remote", "origin", "refs/heads/erin/one")).toBe("");
    expect(gitOk(work, "ls-remote", "origin", "refs/heads/erin/two")).toBe("");
  });

  await test.step("a branch in code mode shows its commit, its code diff and its commits", async () => {
    const bob = commits["bob/columns"] ?? "";
    await page.goto(`${APP}/projects/finance/drafts`);
    const row = page.getByRole("row").filter({ hasText: "bob/columns" });
    await expect(row).toContainText("bob/columns");
    await expect(row.getByRole("img", { name: "Open, ready" })).toBeVisible();
    await expect(
      page.getByRole("row").filter({ hasText: "broken" }).getByRole("img", { name: "Open, build failed" }),
    ).toBeVisible();
    await row.click();
    await page.waitForURL(`${APP}/projects/finance/drafts/bob/columns`);
    await expect(page.getByRole("main").locator("p").getByText(bob.slice(0, 7))).toBeVisible();
    const diff = page.getByRole("region", { name: "Code diff" });
    await expect(diff).toContainText(COLUMNS);
    await expect(diff).toContainText("Two Columns by Bob");
    const draftCommits = page.getByRole("region", { name: "Commits", exact: true });
    await expect(draftCommits.getByRole("link", { name: "bob/columns", exact: true })).toHaveAttribute(
      "href",
      `/projects/finance/commit/${bob}`,
    );
    await expect(draftCommits.getByRole("link", { name: "All commits", exact: true })).toHaveAttribute(
      "href",
      "/projects/finance/commits/bob/columns",
    );
  });

  await test.step("the Code tab shows the files and the commits in a browser with an ad blocker", async () => {
    // EasyPrivacy has the rule `/log?ref=`, the URL of the library for the commits of a ref (#2477).
    const blocked: string[] = [];
    const tracker = /\/log\?ref=/;
    await page.route(tracker, async (route) => {
      blocked.push(route.request().url());
      await route.abort("blockedbyclient");
    });
    await page.goto(`${APP}/projects/finance`);
    await page
      .getByRole("navigation", { name: "Project tabs" })
      .getByRole("link", { name: "Code", exact: true })
      .click();
    await page.waitForURL((url) => url.pathname.startsWith("/projects/finance/tree"));
    await expect(page.getByRole("main").getByRole("link", { name: "aula.json", exact: true })).toBeVisible();
    await page.getByRole("tab", { name: "Commits", exact: true }).click();
    await page.waitForURL((url) => url.searchParams.get("tab") === "commits");
    await expect(page.getByRole("main").getByRole("link", { name: "two columns", exact: true }).first()).toBeVisible();
    await page.unroute(tracker);
    expect(blocked).toEqual([]);
    // The route of the library is not a route of the app.
    const log = await page.request.get(`${APP}/api/artifacts/namespaces/default/repos/finance/log?ref=main`);
    expect(log.status()).toBe(404);
  });

  await test.step("Publish in the web app requires a new review after main moves, and the version page shows what it changed", async () => {
    const original = commits["bob/columns"] ?? "";
    const previous = main();
    await page.goto(`${APP}/projects/finance/drafts/bob/columns`);
    // The top bar of a draft shows the name of the project. The name of the draft is the subject of
    // its first commit. Rename it in the menu of the top bar, with the dialog that renames a project.
    const draftBar = page.locator(".aula-top-bar");
    await expect(draftBar.locator('[aria-current="true"]')).toHaveText("finance");
    await draftBar.getByRole("button", { name: "Options" }).click();
    await page.getByRole("menuitem", { name: "Rename draft" }).click();
    const renameDialog = page.getByRole("dialog", { name: "Rename bob/columns" });
    const nameField = renameDialog.getByRole("textbox", { name: "Name" });
    await nameField.fill("Bob's title");
    await nameField.press("Enter");
    await expect(renameDialog).toBeHidden();
    await expect(draftBar.locator('[aria-current="true"]')).toHaveText("finance");
    await expect(page.getByRole("heading", { level: 1, name: "Bob's title" })).toBeVisible();
    expect((await listed("finance", "bob/columns")).split("\n")[0]).toContain("Bob's title (bob/columns)");
    await page.goto(`${APP}/projects/finance/drafts`);
    const renamedRow = page.getByRole("row").filter({ hasText: "bob/columns" });
    await expect(renamedRow).toContainText("Bob's title");
    await expect(renamedRow).toContainText("bob/columns");
    await page.goto(`${APP}/projects/finance/drafts/bob/columns`);
    await expect(page.getByLabel("Title of the version")).toHaveCount(0);
    // The reviewed base is version 1. Version 2 has since shipped.
    const moved = "main moved: merge main into the draft, then review the new diff";
    await page.getByRole("button", { name: "Publish", exact: true }).click();
    await expect(page.getByText(moved, { exact: false })).toBeVisible();
    expect(main()).toBe(previous);
    // Giving the new main as the base cannot bypass the check of the reviewed pair.
    const forged = await tool(bearer, "publish", {
      repository: "finance",
      draft: "bob/columns",
      commit: original,
      base: previous,
    });
    expect(forged.refused).toBe(true);
    expect(forged.text).toContain(moved);
    // The first squash and the draft have separate roots. Keep Bob's title on conflict.
    gitOk(work, "switch", "bob/columns");
    gitOk(work, "merge", "--allow-unrelated-histories", "-X", "ours", "-m", "Merge main", previous);
    const bob = gitOk(work, "rev-parse", "HEAD");
    gitOk(work, "push", "origin", "bob/columns");
    await expect
      .poll(async () => await listed("finance", "bob/columns"), { timeout: 180_000, intervals: [2000] })
      .toContain(`base ${previous}`);
    await page.reload();
    await expect(page.getByRole("region", { name: "Code diff" })).toContainText("Two Columns by Bob");
    await page.getByRole("button", { name: "Publish", exact: true }).click();
    await expect(page.getByText("Published", { exact: true })).toBeVisible({ timeout: 240_000 });
    await expect(page.getByText("published as version 3")).toBeVisible();
    expect(page.url()).toBe(`${APP}/projects/finance/drafts/bob/columns`);
    await expect(page.getByRole("button", { name: "Publish", exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Close", exact: true })).toHaveCount(0);
    await page.goto(`${APP}/projects/finance/history/3`);
    await expect(page.getByRole("heading", { name: /Version 3/ })).toBeVisible();
    await expect(page.getByRole("region", { name: "Changes", exact: true })).toBeVisible();
    // The version page has the tabs of the draft page, and links to the draft by its name.
    await expect(page.getByRole("main").getByRole("link", { name: "Bob's title", exact: true })).toHaveAttribute(
      "href",
      "/projects/finance/drafts/bob/columns",
    );
    await page.getByRole("tab", { name: "Videos", exact: true }).click();
    await page.waitForURL(`${APP}/projects/finance/history/3?view=videos`);
    await expect(
      page
        .getByRole("region", { name: "Videos", exact: true })
        .getByRole("link", { name: "Watch Two Columns by Bob", exact: true }),
    ).toBeVisible();
    const third = mainVersion(work);
    const copiedPipelines = await local.d1Rows(
      `SELECT id, state, site, branch FROM pipelines WHERE repository = 'finance' AND "commit" = '${third.commit}'`,
    );
    expect(copiedPipelines).toHaveLength(1);
    expect(copiedPipelines[0]).toMatchObject({
      id: `finance@${third.commit}/build/1`,
      state: "passed",
      branch: "main",
    });
    const bobPipeline = (
      await local.d1Rows(
        `SELECT site FROM pipelines WHERE repository = 'finance' AND "commit" = '${bob}' AND state = 'passed' ORDER BY n DESC LIMIT 1`,
      )
    )[0];
    expect(copiedPipelines[0]?.["site"]).toBe(bobPipeline?.["site"]);
    expect(await local.r2Has(`pipelines/finance@${third.commit}/build/1.snapshot.json`)).toBe(true);
    expect(third.parents).toEqual([previous]);
    const lines = third.message.split("\n");
    expect(lines[0]).toBe("Bob's title");
    expect(lines).toContain("Draft: bob/columns");
    expect(lines).toContain(`Source: ${bob}`);
    expect(tree(work, third.commit)).toBe(tree(work, bob));
    expect(lines).toContain(`Base: ${previous}`);
    expect(lines.filter((line) => line.startsWith("Squashed: "))).toEqual([
      `Squashed: ${original} bob/columns`,
      `Squashed: ${bob} Merge main`,
    ]);
    expect(await title("two-columns", session)).toBe("Two Columns by Bob");
    const [mainLine, mainSteps] = (await listed("finance", "main")).split("\n");
    expect(mainLine).toBe(
      `  main @${third.commit}: ${published("two-columns")} ${published("two-columns-short")} (finance@${third.commit}/build/1)`,
    );
    expect(mainSteps).not.toContain("merge");
    expect(copiedPipelines[0]?.["site"]).toMatch(/^[a-z2-7]{52}$/);
    await page.goto(`${APP}/`);
    await expect(section("finance").getByRole("link", { name: videoCard("Two Columns by Bob") })).toHaveAttribute(
      "href",
      published("two-columns"),
    );

    // The History tab lists the three versions, newest first, and each opens its page.
    await page.goto(`${APP}/projects/finance/history`);
    const versions = page.getByRole("list", { name: "Versions" }).getByRole("listitem");
    await expect(versions).toHaveCount(3);
    await expect(versions.nth(0)).toContainText("Version 3 · Bob's title");
    await expect(versions.nth(1)).toContainText("Version 2 · two columns");
    await expect(versions.nth(2)).toContainText("Version 1 · two columns");
    await versions.nth(1).getByRole("link").click();
    await page.waitForURL(`${APP}/projects/finance/history/2`);
    await expect(page.getByRole("heading", { name: "Version 2 · two columns", exact: true })).toBeVisible();
    await expect(page.locator('.aula-top-bar [aria-current="true"]')).toHaveText("finance");

    // The published draft stays on the Drafts page.
    await page.goto(`${APP}/projects/finance/drafts`);
    await expect(
      page.getByRole("row").filter({ hasText: "bob/columns" }).getByRole("img", { name: "Published" }),
    ).toBeVisible();
    expect(refOf(work, "refs/archive/bob/columns/published-3")).toBe(bob);

    // The top bar of a published video shows the name of the video.
    await page.goto(published("two-columns"));
    expect(page.url()).toBe(published("two-columns"));
    await plays(page);
    // The watch page is the top bar and the player: the narrators are in the source.
    await expect(page.getByRole("button", { name: "Update narration for this commit" })).toHaveCount(0);
    await expect(page.getByText("Pre-narrators")).toHaveCount(0);
    const bar = page.locator(".aula-top-bar");
    await expect(bar.locator('[aria-current="true"]')).toHaveText("Two Columns by Bob");
    await bar.getByRole("button", { name: "Options" }).click();
    const path = page.getByRole("menu", { name: "Options" }).getByRole("menuitem");
    await expect(path.nth(0)).toHaveAttribute("href", "/projects/finance");
    await expect(path.nth(1)).toHaveAttribute("aria-current", "true");
    await expect(path.getByText("v3", { exact: true })).toHaveCount(0);
    await page.keyboard.press("Escape");
  });

  await test.step("remote names a new repository, and refuses a name for one that exists", async () => {
    const named = { repository: "handbook", name: "Team handbook" };
    const made = await tool(bearer, "remote", named);
    expect(made.refused, made.text).toBe(false);
    expect(made.text).toContain(`Git URL: ${APP}/git/handbook.git`);
    expect((await tool(bearer, "list", {})).text).toContain("Team handbook (handbook): no version yet");
    const again = await tool(bearer, "remote", { ...named, name: "Another name" });
    expect(again.refused).toBe(true);
    expect(again.text).toContain("the repository handbook exists already: call remote with no name");
    await remoteGit(bearer, "handbook");
    expect((await tool(bearer, "list", {})).text).toContain("Team handbook (handbook): ");
  });

  await test.step("MCP refuses an old base", async () => {
    const merge = main();
    const carol = await tool(bearer, "publish", {
      repository: "finance",
      draft: "carol/columns",
      commit: commits["carol/columns"] ?? "",
      base: gitOk(work, "rev-parse", `${merge}~2`),
    });
    expect(carol.refused).toBe(true);
    expect(carol.text).toContain("main moved: merge main into the draft, then review the new diff");
    expect(main()).toBe(merge);
  });

  await test.step("the web app archives a repository", async () => {
    await page.goto(`${APP}/`);
    // Archive with the name hides the repository from the pages and the MCP tools, refuses its
    // links, pushes and publishes, and refuses a new repository with its name.
    await page.getByRole("button", { name: "More about onboarding" }).click();
    await page.getByRole("menuitem", { name: "Archive" }).click();
    const archiveDialog = page.getByRole("alertdialog");
    await archiveDialog.getByRole("textbox").fill("onboarding");
    // The danger button ends its gradient on aula's error red (#2218).
    await expectWhiteText(archiveDialog.getByRole("button", { name: "Archive project" }), "--aula-error");
    await archiveDialog.getByRole("button", { name: "Archive project" }).click();
    await page.waitForURL(`${APP}/`);
    await expect(section("onboarding")).toBeHidden();
    await expect(section("finance")).toBeVisible();
    expect((await tool(bearer, "list", {})).text).not.toContain("onboarding");
    const archived = await local.d1Rows(
      "SELECT repository, archived_by, archived_at FROM archived_repositories WHERE repository = 'onboarding'",
    );
    expect(archived).toHaveLength(1);
    expect(archived[0]?.["archived_by"]).toBe("alice@example.com");
    expect(String(archived[0]?.["archived_at"])).not.toBe("");

    // Its pages and links give 404, and the MCP tools show, remote and publish refuse it.
    const archivedPage = await fetch(`${APP}/projects/onboarding`, {
      headers: { Cookie: `aula-session=${session}` },
    });
    expect(archivedPage.status).toBe(404);
    for (const link of [
      `${APP}/r/onboarding/two-columns-short/`,
      `${APP}/r/onboarding/@${firstWeek}/two-columns-short/`,
    ]) {
      const answer = await fetch(link, { redirect: "manual" });
      expect(answer.status, link).toBe(404);
    }
    const shown = await tool(bearer, "show", { links: [`${APP}/r/onboarding/two-columns-short/`] });
    expect(shown.refused).toBe(true);
    expect(shown.text).toContain("the repository onboarding is archived");
    const refusedRemote = await tool(bearer, "remote", { repository: "onboarding" });
    expect(refusedRemote.refused).toBe(true);
    expect(refusedRemote.text).toContain("the repository onboarding is archived");
    const refusedPublish = await tool(bearer, "publish", {
      base: "none",
      repository: "onboarding",
      draft: "first-week",
      commit: firstWeek,
    });
    expect(refusedPublish.refused).toBe(true);
    expect(refusedPublish.text).toContain("the repository onboarding is archived");

    // A push is refused with the same message, and a new repository of the name is refused too.
    gitOk(onboarding, "switch", "first-week");
    await writeFile(join(onboarding, "archived.txt"), "after archive\n");
    gitOk(onboarding, "add", ".");
    gitOk(onboarding, "commit", "-m", "after archive");
    const push = git(onboarding, "push", "origin", "first-week");
    expect(push.status).not.toBe(0);
    expect(push.output).toContain("the repository onboarding is archived");
    const duplicate = await actionAs(session, "/actions/project/create", "POST", {
      repository: "onboarding",
      name: "Onboarding",
    });
    expect(duplicate.status).toBe(200);
    expect(await duplicate.text()).toContain("An archived project has this address. Change it.");
    expect((await tool(bearer, "list", {})).text).not.toContain("onboarding");
  });

  await test.step("limits: a build over the limit is refused, a new commit under it builds, and a token over the limit gets HTTP 429", async () => {
    const email = "alice@example.com";
    const limit = HIGH_LIMITS.buildsPerPersonPerHour;
    // Fill D1 up to buildsPerPersonPerHour with builds of alice in the last hour, in a repository
    // that git does not have: a restart of `wrangler dev` with low limits takes too long for the
    // test, and a restart during a build keeps the build's slot of the gate.
    const now = new Date().toISOString();
    await local.d1Run(`INSERT INTO pipelines (id, kind, repository, branch, "commit", n, state, pushed_by, created_at, queued_at)
       WITH RECURSIVE k(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM k WHERE i < ${String(limit)})
       SELECT 'limits-fill@' || i || '/build/1', 'build', 'limits-fill', 'main', 'fill' || i, 1, 'passed', '${email}', '${now}', '${now}' FROM k`);
    const reached = `Build limit reached: ${String(limit)} builds in one hour (buildsPerPersonPerHour) for ${email}.`;
    // A new push over the limit is refused. From the commit of portuguese: under the limit, its
    // build runs and fails at once.
    gitOk(work, "switch", "-c", "limits/refused", commits["portuguese"] ?? "");
    await writeFile(join(work, "limits.txt"), "over the limit\n");
    gitOk(work, "add", "limits.txt");
    gitOk(work, "commit", "-m", "over the limit");
    gitOk(work, "push", "origin", "limits/refused");
    const refusedCommit = gitOk(work, "rev-parse", "HEAD");
    commits["limits/refused"] = refusedCommit;
    await expect
      .poll(async () => (await listed("finance", "limits/refused")).split("\n")[0] ?? "", { timeout: 60_000 })
      .toContain(": the build was refused");
    const refused = await listed("finance", "limits/refused");
    expect(refused).toContain(reached);
    expect(refused).toMatch(/The commit [0-9a-f]{7} was not built\. After \d\d:\d\d, push a new commit to build it:/);
    expect(refused).toContain(`The commit ${refusedCommit.slice(0, 7)} was not built. After `);
    expect(refused).toContain('git commit --allow-empty -m "Build again" && git push');
    expect(refused).not.toContain("/r/finance/@");
    expect(await local.r2Has(`pipelines/finance@${refusedCommit}/build/1.json`)).toBe(true);
    expect(await local.r2Has(`running/finance/${refusedCommit}.json`)).toBe(false);
    expect(
      (
        await local.d1Rows(
          `SELECT state FROM pipelines WHERE repository = 'finance' AND "commit" = '${refusedCommit}' AND id = 'finance@${refusedCommit}/build/1'`,
        )
      )[0]?.["state"],
    ).toBe("refused");
    // The pipeline page, the draft page and the commit page show the state and the message.
    expect(await writerHtml(session, `/repositories/finance/pipelines/${refusedCommit}/build/1`)).toContain(
      '"state":"refused"',
    );
    await page.goto(`${APP}/projects/finance/drafts/limits/refused`);
    await expect(page.getByRole("link", { name: "The newest build was refused", exact: true })).toHaveAttribute(
      "href",
      `/repositories/finance/pipelines/${refusedCommit}/build/1`,
    );
    await expect(page.locator("pre").filter({ hasText: reached }).first()).toBeVisible();
    await page.goto(`${APP}/projects/finance/commit/${refusedCommit}`);
    await expect(page.getByRole("link", { name: "Error", exact: true })).toHaveAttribute(
      "href",
      `/repositories/finance/pipelines/${refusedCommit}/build/1`,
    );
    await expect(page.locator("pre").filter({ hasText: reached }).first()).toBeVisible();
    // A retry counts as a build of its person for buildsPerPersonPerHour: over the limit, it is
    // refused too.
    const refusedRetry = await tool(bearer, "retry", { pipeline: `finance@${refusedCommit}/build/1` });
    expect(refusedRetry.refused, refusedRetry.text).toBe(true);
    expect(refusedRetry.text).toContain(reached);
    expect(
      (await local.d1Rows(`SELECT state, pushed_by FROM pipelines WHERE id = 'finance@${refusedCommit}/build/2'`))[0],
    ).toEqual({
      state: "refused",
      pushed_by: email,
    });

    // Under the limit again (as after the hour), an empty commit builds: its build runs (and fails
    // at the language of portuguese), and is not refused.
    await local.d1Run("DELETE FROM pipelines WHERE repository = 'limits-fill'");
    gitOk(work, "commit", "--allow-empty", "-m", "Build again");
    gitOk(work, "push", "origin", "limits/refused");
    const afterHour = gitOk(work, "rev-parse", "HEAD");
    commits["limits/refused"] = afterHour;
    await expect
      .poll(
        async () => {
          const line = (await listed("finance", "limits/refused")).split("\n")[0] ?? "";
          return line.includes(": building") ? "" : line;
        },
        { timeout: 90_000, intervals: [2000] },
      )
      .toContain(`@${afterHour}: the build failed`);
    expect(await listed("finance", "limits/refused")).toContain("the repository is in pt-BR");

    // A write token of remote over tokensPerPersonPerHour gets HTTP 429 with the time: fill the
    // starts of the last hour up to the limit, as the builds above.
    const tokens = HIGH_LIMITS.tokensPerPersonPerHour;
    await local.d1Run(`INSERT INTO starts (kind, person, at)
       WITH RECURSIVE k(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM k WHERE i < ${String(tokens)})
       SELECT 'token', '${email}', ${String(Date.now())} FROM k`);
    const refusedToken = await mcp(bearer, "tools/call", { name: "remote", arguments: { repository: "finance" } });
    expect(refusedToken.status).toBe(429);
    const tokenRefused = await refusedToken.text();
    expect(tokenRefused).toContain(
      `Token limit reached: ${String(tokens)} write tokens in one hour (tokensPerPersonPerHour) for ${email}.`,
    );
    expect(tokenRefused).toMatch(/Try again after \d\d:\d\d\./);
  });

  await test.step("Sign out ends the session at Keycloak too", async () => {
    // A deploy of a new version of @beff/aula-cloud changes the web app (#2244): a tab of the old
    // one does not render the props of the new Worker with its old code. Its next visit gets 409
    // and loads the page in full. The version of the pages is the semver of the package.
    await page.goto(`${APP}/projects/finance`);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const old = (await pageDataOf(`${APP}/`, session)).version;
    const manifest: unknown = JSON.parse(await readFile(join(ROOT, "packages/aula-cloud/package.json"), "utf8"));
    expect(old).toBe(Reflect.get(Object(manifest), "version"));
    const workerFile = join(app, "node_modules/@beff/aula-cloud/dist/worker.js");
    const code = await readFile(workerFile, "utf8");
    expect(code.split(versionInWorker(old)).length - 1).toBe(1);
    const deployed = old.replace(/\d+$/, (patch) => String(Number(patch) + 1));
    await writeFile(workerFile, code.replace(versionInWorker(old), versionInWorker(deployed)));
    await expect.poll(async () => (await pageDataOf(`${APP}/`, session)).version, { timeout: 30_000 }).toBe(deployed);
    const loaded = loads;
    await page.locator(".aula-top-bar").getByRole("link", { name: "Home", exact: true }).click();
    await page.waitForURL(`${APP}/`);
    await expect.poll(() => loads).toBe(loaded + 1);
    const data: unknown = JSON.parse((await page.locator('script[data-page="app"]').textContent()) ?? "null");
    expect(Reflect.get(Object(data), "version")).toBe(deployed);
    expect(errors).toEqual([]);

    await page.getByRole("button", { name: "alice@example.com" }).click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    // Keycloak ends its session with no page to confirm (the app sends client_id and
    // post_logout_redirect_uri) and comes back to the app, which has no session: it sends the
    // browser to the sign-in page of the issuer, which asks for the password again.
    await page.waitForURL((url) => url.href.startsWith(`${ISSUER}/protocol/openid-connect/auth`), {
      timeout: 30_000,
    });
    await expect(page.locator("#username")).toBeVisible();
    await expect(page.getByText("alice@example.com")).toHaveCount(0);
  });

  await test.step("every page and link sends the browser to sign-in, and the media origin refuses a direct request", async () => {
    // Every page and link needs a session: with no session the app sends the browser to /login with
    // next.
    const root = await fetch(`${APP}/`, { redirect: "manual" });
    expect(root.status).toBe(302);
    expect(root.headers.get("location")).toBe(`/login?next=${encodeURIComponent("/")}`);
    for (const link of [published("two-columns"), preview("maria/two-columns", "two-columns")]) {
      const path = new URL(link).pathname;
      const answer = await fetch(link, { redirect: "manual" });
      expect(answer.status, link).toBe(302);
      expect(answer.headers.get("location"), link).toBe(`/login?next=${encodeURIComponent(path)}`);
    }
    // The link of a series with no video asks for sign-in first, and keeps the link for next.
    const series = await fetch(`${APP}/r/finance/`, { redirect: "manual" });
    expect(series.status).toBe(302);
    expect(series.headers.get("location")).toBe(`/login?next=${encodeURIComponent("/r/finance/")}`);
    // The media origin checks the sign-in before it reads the site: no grant or cookie gets 403,
    // also for a site that does not exist.
    for (const path of [
      `/s/${site}/two-columns/`,
      `/s/${site}/two-columns/aula-bundle-0a1b2c3d.json`,
      "/s/nosuchlinkxx/",
    ]) {
      expect((await fetch(`${MEDIA}${path}`)).status, path).toBe(403);
    }
  });

  await test.step("a member signs in at a video link, and the link plays", async () => {
    const timed = published("two-columns") + "?t=1";
    await page.goto(timed);
    await page.waitForURL((url) => url.href.startsWith(`${ISSUER}/protocol/openid-connect/auth`));
    await page.locator("#username").fill("alice");
    await page.locator("#password").fill("alice");
    await page.locator("#kc-login").click();
    await page.waitForURL(timed);
    expect(page.url()).toBe(timed);
    await expect(page.locator(".aula-top-bar")).toBeVisible();
    const player = page.frameLocator("iframe");
    await expect(player.locator("main")).toHaveAttribute("data-build", "done", { timeout: 120_000 });
    expect(
      page
        .frames()
        .some((frame) => frame.url().startsWith(MEDIA) && new URL(frame.url()).searchParams.get("t") === "1"),
    ).toBe(true);
    await expect(player.getByRole("alert")).toBeHidden();
  });
});
