import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import {
  cp,
  mkdir,
  mkdtempDisposable,
  readdir,
  readFile,
  rename,
  rm,
  symlink,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";

import { expect } from "@playwright/test";

import {
  APP,
  endIssuerSession,
  install,
  ISSUER,
  MEDIA,
  mcp,
  playerVersion,
  putHosted,
  r2Has,
  ROOT,
  run,
  GENERATED_CONFIG,
  setDevVar,
  signIn,
  webSession,
  test,
  appToken,
  wrangler,
  wranglerDev,
} from "../cloud-setup.ts";
import { plays } from "../host-page.ts";
import { rpc, showInHost } from "../mcp-host.ts";

// aula-cloud end to end, as a company runs it (../cloud-setup.ts): a copy of example/ of
// @beff/aula-cloud with the packed package, the hosted files of English put into the local R2
// from the site of the fixtures (so the first player downloads none of them), the packed player
// served by a local fake npm registry, and `wrangler dev` with the local URLs (on this machine,
// with its Containers in Docker). The Worker starts with no player in R2: the first build gets
// the player of this checkout from the fake registry and stores it in R2, and the site plays
// from R2. The app is the OAuth server of the MCP clients, and a real Keycloak (Docker, the
// realm of ../keycloak/) is its sign-in: a client registers, signs in, calls a tool, refreshes
// its token and calls again, and a refresh fails once the session at Keycloak ended.
// With no route to aula.lucasavila.com, the CLI of this checkout checks a repository whose
// aula.json has the app as its `cloud`, and downloads its hosted files from the app. Then real
// `git` pushes a repository of two videos of the fixtures (npm ci gets the packed aula and CLI
// from R2) to branches with the clone command of `remote`, whose token is in an Authorization
// header and not in the URL. Each push is built in a Container: the test plays a preview link
// of `list`, sees the errors of a broken commit and of a repository of another language, the
// requests that code in the Container can make, the card of `show` in a host of MCP Apps
// (../mcp-host.ts: Open plays the commit, Publish makes the first main), and `publish` (a
// fast-forward, a merge and a conflict). A second repository of one video, "onboarding", is
// built and published too. The web app signs in at Keycloak, creates a repository, lists the
// published videos of each repository and plays one, plays a video of main in a frame, shows a
// branch (its history with its builds, a commit's diff and videos, its check, its code diff, its
// video beside the video of main), publishes it (the home page shows its new title), deletes a
// branch and archives a repository. Only in Chromium: the other browsers play the same player in
// player-package.spec.ts.

/** The CLI of this checkout. */
const CLI = join(ROOT, "packages/aula-cli/src/cli.ts");

/** The environment of a process with no route to aula.lucasavila.com, nor to any host but this
 * machine: Node's fetch sends every other request to a proxy that is not there. */
const OFFLINE = {
  ...process.env,
  NODE_USE_ENV_PROXY: "1",
  HTTP_PROXY: "http://127.0.0.1:9",
  HTTPS_PROXY: "http://127.0.0.1:9",
  NO_PROXY: "localhost,127.0.0.1",
};

/** A request of an action of the web app, with the origin, the optional session cookie and the
 * JSON body that it needs. */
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

/** A request of an action of the web app, with the origin and the JSON body that it needs. */
const action = (path: string, method: string, body?: object | null | undefined) => actionAs(null, path, method, body);

/** A verdict of the signed-in writer `session` on the head commit of a branch, as the branch page
 * sends it. */
async function verdictAs(
  session: string,
  repository: string,
  branch: string,
  commit: string,
  verdict: "approved" | "changes",
): Promise<void> {
  const answer = await actionAs(session, `/repositories/${repository}/verdict`, "POST", {
    branch,
    commit,
    verdict,
  });
  expect(answer.status).toBe(303);
}

/** Runs SQL on the local D1 database of `app` and gives its rows. */
function d1Rows(app: string, sql: string): Record<string, unknown>[] {
  const output = wrangler(app, ["d1", "execute", "DB", "--local", "--json", "--command", sql]);
  const parsed: unknown = JSON.parse(output);
  const first: unknown = Array.isArray(parsed) ? parsed[0] : parsed;
  const results: unknown = Reflect.get(Object(first), "results");
  return Array.isArray(results)
    ? results.flatMap((row) =>
        row != null && typeof row === "object" ? [Object.fromEntries(Object.entries(row))] : [],
      )
    : [];
}

/** The HTML of a page of the web app, with the session cookie `session`. */
async function writerHtml(session: string, path: string): Promise<string> {
  const answer = await fetch(`${APP}${path}`, { headers: { Cookie: `aula-session=${session}` } });
  expect(answer.status, path).toBe(200);
  return await answer.text();
}

/** The JSON object at `key` of the local R2 of `app`. */
function r2Json(app: string, key: string): unknown {
  return JSON.parse(wrangler(app, ["r2", "object", "get", `aula-cloud-bundles/${key}`, "--pipe", "--local"]));
}

/** The published link of a video of the repository of the test. */
const published = (video: string) => `${APP}/r/finance/${video}/`;

/** The title of a published video, from its bundle. */
async function title(video: string): Promise<string> {
  const moved = await fetch(published(video), { redirect: "manual" });
  const bundle = await fetch(`${moved.headers.get("location") ?? ""}aula-bundle.json`);
  return String(Reflect.get(Object(await bundle.json()), "title"));
}

/** The files of the repository in git, in the work tree of a clone. */
const COLUMNS = "two-columns/index.ts";
const SHORT = "two-columns-short/index.ts";
const CHAPTER = "two-columns/a-bank-in-two-columns.ts";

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
 * the install `app` as hosted files: the Worker serves them to the Container at `origin`,
 * as it serves npm's registry. Gives the path and the URL of each. */
async function hostPacked(app: string, origin: string, packed: { aula: string; cli: string }) {
  const hosted: Record<string, { path: string; url: string }> = {};
  for (const [name, path] of [
    ["aula", packed.aula],
    ["aula-cli", packed.cli],
  ] as const) {
    const sha256 = createHash("sha256")
      .update(await readFile(path))
      .digest("hex");
    wrangler(app, [
      "r2",
      "object",
      "put",
      `aula-cloud-bundles/hosted/${sha256}/${name}.tgz`,
      "--file",
      path,
      "--local",
    ]);
    hosted[name] = { path, url: `${origin}/npm/${sha256}/${name}.tgz` };
  }
  return hosted;
}

/** A packed tarball of `from` whose package.json version is `version`. A player also gets that
 * version in its `aula-player.json`. */
async function packedAt(from: string, folder: string, name: string, version: string, player: boolean): Promise<string> {
  const out = join(folder, `${name}-${version}.tgz`);
  await using stage = await mkdtempDisposable(join(folder, `stage-${name}-`));
  const unpacked = spawnSync("tar", ["-xzf", from, "-C", stage.path], { encoding: "utf8" });
  expect(unpacked.status, unpacked.stderr).toBe(0);
  const root = join(stage.path, "package");
  const manifest: unknown = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
  Reflect.set(Object(manifest), "version", version);
  await writeFile(join(root, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  if (player) {
    const playerManifest: unknown = JSON.parse(await readFile(join(root, "aula-player.json"), "utf8"));
    Reflect.set(Object(playerManifest), "aula", version);
    await writeFile(join(root, "aula-player.json"), `${JSON.stringify(playerManifest, null, 2)}\n`);
  }
  const packed = spawnSync("npm", ["pack", "--pack-destination", folder], {
    cwd: root,
    encoding: "utf8",
    timeout: 60_000,
  });
  expect(packed.status, packed.stdout + packed.stderr).toBe(0);
  const made = packed.stdout.trim().split("\n").at(-1) ?? "";
  await rename(join(folder, made), out);
  return out;
}

/** A repository `name` in `folder` of the videos of the fixtures two-columns and two-columns-short,
 * with the entry `entry`, the example kit, and its package-lock.json, whose aula and CLI are the
 * packed ones at their URLs in `hosted`: what Claude pushes. Gives its folder. */
async function testRepository(
  folder: string,
  hosted: Record<string, { path: string; url: string }>,
  name: string,
  entry: string,
): Promise<string> {
  const repository = join(folder, `${name}-repository`);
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
  await writeFile(
    join(repository, "aula.json"),
    '{\n  "entry": "./index.ts",\n  "theme": "./theme.ts",\n  "language": "en"\n}\n',
  );
  await writeFile(join(repository, "theme.ts"), "const theme = {};\nexport default theme;\n");
  await writeFile(join(repository, "index.ts"), entry);
  const manifest = {
    name,
    private: true,
    type: "module",
    dependencies: {
      "@beff/aula": "file:vendor/aula.tgz",
      "@beff/aula-cli": "file:vendor/aula-cli.tgz",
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
    ["GET", "https://aula.lucasavila.com/"],
    ["GET", "https://aula.lucasavila.com/aula-voice/models/aula-voice/${"0".repeat(64)}/aula-voice.avw"],
    ["GET", ${JSON.stringify(hosted)}, true],
    ["POST", "http://source/finance.git/git-receive-pack"],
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

/** The environment of `git` in `cwd`, with no config of this machine or of a person. */
function gitEnv() {
  return {
    ...process.env,
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_TERMINAL_PROMPT: "0",
    GIT_AUTHOR_NAME: "Alice",
    GIT_AUTHOR_EMAIL: "alice@example.com",
    GIT_COMMITTER_NAME: "Alice",
    GIT_COMMITTER_EMAIL: "alice@example.com",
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

/** A string for the shell, in single quotes. */
const shellQuote = (value: string): string => `'${value.replaceAll("'", `'\\''`)}'`;

test("aula-cloud: builds give links that play, and git keeps a repository, with the tokens of the app", async ({
  browser,
  page,
  cloud,
}) => {
  test.setTimeout(600_000);
  cloud.registry.clear();
  await using temp = await mkdtempDisposable(join(tmpdir(), "aula-cloud-e2e-"));
  // The packages at this checkout's version, packed (the fixture `cloud`): aula and its CLI for the
  // repositories in git (built while the app installs), the player and aula-cloud for the app.
  const { packed } = cloud;
  const aulaCli = packed.aulaCli();
  const app = join(temp.path, "videos-app");
  await install(app, packed.cloud);
  const { version, manifest } = await playerVersion();
  const hostedFiles = await putHosted(app, manifest);
  const hostedUrl = String(Reflect.get(Object(hostedFiles[0]), "url"));
  const hostedSha256 = String(Reflect.get(Object(hostedFiles[0]), "sha256"));
  const hostedName = String(Reflect.get(Object(hostedFiles[0]), "name"));
  const hosted = await hostPacked(app, new URL(hostedUrl).origin, await aulaCli);
  const source = await testRepository(temp.path, hosted, "finance", FINANCE);
  const onboardingSource = await testRepository(temp.path, hosted, "onboarding", ONBOARDING);
  const short = join(onboardingSource, SHORT);
  await writeFile(short, (await readFile(short, "utf8")).replace("say`Two Columns Short`", "say`Your First Week`"));

  const keycloakServer = await cloud.issuer;
  // Keycloak's own start time, for the log of CI.
  console.log(/Keycloak .* started in [\d.]+s/.exec(keycloakServer.output)?.[0]);
  await test.step("the install starts with no player in R2", async () => {
    expect(r2Has(app, `players/${version}/aula-player.json`)).toBe(false);
    expect(cloud.registry.requests).toEqual([]);
  });
  const dev = await wranglerDev(app, "wrangler-dev.log", cloud.registry.url);
  await using stopped = {
    [Symbol.asyncDispose]: async () => {
      await dev[Symbol.asyncDispose]();
    },
  };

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
      ["publish", { repository: "finance", commit: "0".repeat(40) }],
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
  await using closeClientBrowser = { [Symbol.asyncDispose]: () => clientBrowser.close() };
  let bearer = "";
  let session = "";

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
    await using closeOther = { [Symbol.asyncDispose]: () => other.close() };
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
      "Call list again until",
      "Call show",
      "call publish",
      "update @beff/aula-cli to the version of the app",
      "approve the latest version on the branch page",
      "agent cannot approve",
      // What a repository must have.
      "aula.json at the top",
      "package.json and package-lock.json",
      "npm ci",
      "@beff/aula-cli in the dependencies",
      'The language of this app, en, as the "language" of aula.json',
      "no player for aula <version>",
      // How long a build takes.
      "call list again after about 15 seconds",
      // The build has no Internet.
      "The build has no Internet",
      "registry.npmjs.org",
      "aula's hosted files",
      // The tokens.
      "the git URL holds no token",
      "If git says that the token expired, call remote again and run the git config command that it gives.",
      "Do not give a token to the person",
      "do not write it into a commit",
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
    for (const name of names) expect(name).not.toMatch(/approve|verdict/i);
    const description = (name: string): string => {
      const found: unknown = Array.isArray(tools)
        ? tools.find((one) => Reflect.get(Object(one), "name") === name)
        : null;
      return String(Reflect.get(Object(found), "description"));
    };
    for (const phrase of ["git config", "refused as a whole", "Authorization header", "not in the URL"]) {
      expect(description("remote")).toContain(phrase);
    }
    for (const phrase of [
      "the step that failed",
      "the last 20,000 characters",
      "building: <step>",
      "no review yet",
      "approved",
      "changes asked",
      "older aula than this app",
    ]) {
      expect(description("list")).toContain(phrase);
    }
    expect(description("list")).not.toContain("<video> part");
    for (const phrase of ["approve", "cannot approve", "verdict"]) {
      expect(description("publish")).toContain(phrase);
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
    const start = all.indexOf(repository);
    if (start === -1) return "";
    // The lines of the repository: up to the next line that is not indented (the next repository).
    const next = all.slice(start + 1).findIndex((line) => !line.startsWith(" "));
    const lines = all.slice(start + 1, next === -1 ? all.length : start + 1 + next);
    const at = lines.findIndex((line) => line.startsWith(`  ${name} @`));
    if (at === -1) return "";
    const rest = lines.slice(at + 1);
    const end = rest.findIndex((line) => !line.startsWith("    "));
    return [lines[at], ...rest.slice(0, end === -1 ? rest.length : end)].join("\n");
  };
  const preview = (name: string, video: string) => `${APP}/r/finance/@${commits[name] ?? ""}/${video}/`;
  /** The second repository, of one video, and the commit of its branch. */
  const onboarding = join(temp.path, "onboarding");
  let firstWeek = "";

  await test.step("remote makes a repository; a branch push goes through, also one over 1 MiB", async () => {
    expect((await tool(bearer, "list", {})).text).toContain("no repository yet");
    expect((await tool(bearer, "remote", { repository: "../finance" })).refused).toBe(true);
    const remote = await remoteGit(bearer, "finance");
    gitShellOk(temp.path, remote.command);
    expect(gitOk(work, "remote", "get-url", "origin")).toBe(remote.url);
    expect(gitOk(work, "remote", "get-url", "origin")).not.toContain(remote.token);
    // The repository with recording.bin (2 MiB): over 1 MiB, git sends a
    // probe request first (its body is only a flush, 0000).
    await cp(source, work, { recursive: true });
    gitOk(work, "switch", "-c", "maria/two-columns");
    gitOk(work, "add", ".");
    gitOk(work, "commit", "-m", "two columns");
    gitOk(work, "push", "origin", "maria/two-columns");
    commits["maria/two-columns"] = gitOk(work, "rev-parse", "HEAD");
    await expect
      .poll(() => listed("finance", "maria/two-columns"))
      .toMatch(/^ {2}maria\/two-columns @[0-9a-f]{40} \(no review yet\): /);
  });

  await test.step("an expired or wrong token says how to refresh it, and a push and fetch after the refresh work", async () => {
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
    await branch("bob/columns", base, () => edit(COLUMNS, "say`Two Columns`", "say`Two Columns by Bob`"));
    await branch("carol/columns", base, () => edit(COLUMNS, "say`Two Columns`", "say`Two Columns by Carol`"));
    await branch("alice/short", base, () => edit(SHORT, "say`Two Columns Short`", "say`Two Columns Short by Alice`"));
    await branch("broken", base, () =>
      edit(CHAPTER, "export default AulaChapter(", 'throw new Error("a broken chapter");\nexport default AulaChapter('),
    );
    await branch("portuguese", base, () => edit("aula.json", '"language": "en"', '"language": "pt-BR"'));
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

  await test.step("the builds list shows a build while it is building, and then its state", async () => {
    await expect
      .poll(() => writerHtml(session, "/builds"), { timeout: 180_000, intervals: [1000] })
      .toContain('"state":"building"');
  });
  await test.step("the upload route and the old upload links are gone", async () => {
    expect((await fetch(`${APP}/v/nosuchlinkxx/`, { redirect: "manual" })).status).toBe(404);
    const upload = await fetch(`${APP}/upload/anything`, {
      method: "POST",
      body: "x",
      redirect: "manual",
    });
    expect([404, 405]).toContain(upload.status);
  });

  await test.step("each push is built: list gives its step while it runs, then its links or its errors", async () => {
    const names = [
      ...Object.keys(commits).map((name) => ["finance", name] as const),
      ["onboarding", "first-week"] as const,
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
    // A build that runs gives its step and the seconds since the push; before its Builder
    // starts, only "building".
    for (const line of building) expect(line).toMatch(/: building(: [a-zA-Z ]+, \d+ s)?$/);
    // After the build, the time of each step, from the push to the store of the site.
    const times =
      /^ {4}wait \d+ s · Container start \d+ s · git checkout \d+ s · npm ci \d+ s · player \d+ s · aula check \d+ s · aula site \d+ s · merge base \d+ s · base build \d+ s · aula diff \d+ s · store \d+ s \(total \d+ s\)$/;
    const changes = /^ {4}changes \d+ videos?, \d+ chapters?$/;
    for (const name of ["maria/two-columns", "bob/columns", "carol/columns", "alice/short"]) {
      const [line, changesLine, steps] = (await listed("finance", name)).split("\n");
      expect(line).toBe(
        `  ${name} @${commits[name] ?? ""} (no review yet): ${preview(name, "two-columns")} ${preview(name, "two-columns-short")}`,
      );
      expect(changesLine).toMatch(changes);
      expect(steps).toMatch(times);
    }
    const [firstWeekLine, firstWeekChanges, firstWeekSteps] = (await listed("onboarding", "first-week")).split("\n");
    expect(firstWeekLine).toBe(
      `  first-week @${firstWeek} (no review yet): ${APP}/r/onboarding/@${firstWeek}/two-columns-short/`,
    );
    expect(firstWeekChanges).toMatch(changes);
    expect(firstWeekSteps).toMatch(times);
    const broken = await listed("finance", "broken");
    expect(broken).toContain("the build failed");
    expect(broken).toContain("aula check failed");
    expect(broken).toContain("a broken chapter");
    expect(broken).not.toContain(APP);
    expect((await fetch(preview("broken", "two-columns"), { redirect: "manual" })).status).toBe(404);
    expect(await listed("finance", "portuguese")).toContain(
      "the repository is in pt-BR: this app builds repositories in en (language en of aula-cloud.jsonc), and R2 has only their hosted files",
    );
    // The first build got the player of this checkout from the fake registry and stored it in R2.
    expect(cloud.registry.requests).toContain(`/@beff/aula-player/-/aula-player-${version}.tgz`);
    expect(r2Has(app, `players/${version}/aula-player.json`)).toBe(true);
  });

  await test.step("the builds list has the passed and failed states, and a failed build names its step", async () => {
    const html = await writerHtml(session, "/builds");
    expect(html).toContain('"state":"passed"');
    expect(html).toContain('"state":"failed"');
    expect(html).toContain('"step":"aula check"');
  });

  await test.step("with no route to aula.lucasavila.com, a repository whose cloud is the app checks with the hosted files of the app", async () => {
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
    await writeFile(join(root, "theme.ts"), "const theme = {};\nexport default theme;\n");
    await writeFile(join(root, "index.ts"), 'export { default } from "./two-columns/index.ts";\n');
    const cache = join(temp.path, "cloud-cache");
    const env = { ...OFFLINE, AULA_CACHE: cache };
    const blocked = spawnSync(
      process.execPath,
      ["-e", 'fetch("https://aula.lucasavila.com/").then(() => process.exit(0), () => process.exit(3))'],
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
      "GET https://aula.lucasavila.com/ 403",
      `GET https://aula.lucasavila.com/aula-voice/models/aula-voice/${"0".repeat(64)}/aula-voice.avw 404`,
      `GET ${hostedUrl} 200 ${hostedSha256}`,
      "POST http://source/finance.git/git-receive-pack 403",
    ]) {
      expect(egress, line).toContain(line);
    }
  });

  // After the builds: the first Container start makes Docker change the machine's network, and
  // Chromium fails requests in flight with ERR_NETWORK_CHANGED, which stops the page load.
  await test.step("the preview link of a commit plays", async () => {
    const target = await fetch(preview("maria/two-columns", "two-columns"), { redirect: "manual" });
    expect(target.status).toBe(302);
    expect(target.headers.get("location")).toMatch(new RegExp(`^${MEDIA}/s/[a-z2-7]+/two-columns/(?:\\?.*)?$`));
    const answer = await page.goto(preview("maria/two-columns", "two-columns"));
    expect(answer?.headers()["cross-origin-opener-policy"]).toBe("same-origin");
    expect(answer?.headers()["cross-origin-embedder-policy"]).toBe("require-corp");
    await plays(page);
    // The built site serves a Range request of a file of its tar and a 404 for a missing path.
    const id = /\/s\/([a-z2-7]+)\//.exec(target.headers.get("location") ?? "")?.[1] ?? "";
    const path = `${MEDIA}/s/${id}/two-columns/aula-bundle.json`;
    const ranged = await fetch(path, { headers: { Range: "bytes=0-99" } });
    expect(ranged.status).toBe(206);
    const full = Buffer.from(await (await fetch(path)).arrayBuffer());
    expect(ranged.headers.get("content-range")).toBe(`bytes 0-99/${String(full.length)}`);
    expect(Buffer.from(await ranged.arrayBuffer()).equals(full.subarray(0, 100))).toBe(true);
    expect((await fetch(`${MEDIA}/s/${id}/not-in-the-site`)).status).toBe(404);
  });

  await test.step("publish needs a person's approval, refuses a failed build, and publishes onboarding", async () => {
    expect((await tool(bearer, "publish", { repository: "finance", commit: "c3d4" })).refused).toBe(true);
    expect((await tool(bearer, "publish", { repository: "nosuchrepository", commit: base })).refused).toBe(true);
    // No verdict yet: publish via MCP refuses and names the commit.
    const unapproved = await tool(bearer, "publish", { repository: "finance", commit: base });
    expect(unapproved.refused).toBe(true);
    expect(unapproved.text).toContain(base);
    expect(unapproved.text).toContain("not approved");
    expect(main()).toBe("");
    expect((await fetch(published("two-columns"), { redirect: "manual" })).status).toBe(404);

    // A person approves a failed build on the branch page; publish still refuses for the build.
    await verdictAs(session, "finance", "broken", commits["broken"] ?? "", "approved");
    const broken = await tool(bearer, "publish", { repository: "finance", commit: commits["broken"] ?? "" });
    expect(broken.refused).toBe(true);
    expect(broken.text).toContain("failed its build");

    // A person approves onboarding, then the MCP tool publish succeeds.
    await verdictAs(session, "onboarding", "first-week", firstWeek, "approved");
    expect(await tool(bearer, "publish", { repository: "onboarding", commit: firstWeek })).toEqual({
      text: [`main of onboarding is ${firstWeek}`, `${APP}/r/onboarding/two-columns-short/`].join("\n"),
      refused: false,
    });
    // The finance branch is approved for the card's Publish.
    await verdictAs(session, "finance", "maria/two-columns", base, "approved");
  });

  await test.step("show gives a card in the chat: Open plays the commit, and Publish makes main", async () => {
    const link = preview("maria/two-columns", "two-columns");
    await using chat = { page: await page.context().newPage(), [Symbol.asyncDispose]: () => chat.page.close() };
    const { view, log } = await showInHost(chat.page, bearer, [link]);
    const card = view.getByRole("article");
    await expect(card.getByRole("heading")).toHaveText("two-columns");
    await expect(card).toContainText(`finance · maria/two-columns @${base.slice(0, 7)} · not published`);
    await card.getByRole("button", { name: "Open the video" }).click();
    await expect.poll(() => log.opened).toEqual([link]);
    await using tab = { page: await page.context().newPage(), [Symbol.asyncDispose]: () => tab.page.close() };
    await tab.page.goto(link);
    await plays(tab.page);

    await card.getByRole("button", { name: "Publish" }).click();
    await expect(card).toContainText("finance · published");
    await expect(card.getByRole("status")).toHaveText(published("two-columns"));
    const said = [`main of finance is ${base}`, published("two-columns"), published("two-columns-short")].join("\n");
    expect(log.calls).toEqual([
      {
        params: { name: "publish", arguments: { repository: "finance", commit: base } },
        result: { content: [{ type: "text", text: said }], isError: false },
      },
    ]);
    expect(log.context).toEqual([`Publish of two-columns (finance @${base}): ${said}`]);
    expect(main()).toBe(base);
    // Open now opens the published link.
    await card.getByRole("button", { name: "Open the video" }).click();
    await expect.poll(() => log.opened).toEqual([link, published("two-columns")]);
    await tab.page.goto(published("two-columns"));
    await plays(tab.page);
    expect(log.requests).toEqual([]);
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

  /** The banner and the videos of a repository on the front page. */
  const section = (repository: string) => page.getByRole("listitem", { name: `Repository ${repository}`, exact: true });

  await test.step("with no session, a public install shows the published videos and no writer controls", async () => {
    await page.goto(`${APP}/`);
    await expect(page.getByRole("link", { name: "Sign in" })).toHaveAttribute(
      "href",
      `/login?next=${encodeURIComponent("/")}`,
    );
    await expect(page.getByRole("button", { name: "Sign out" })).toHaveCount(0);
    await expect(page.getByText("alice@example.com")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Create", exact: true })).toHaveCount(0);
    await expect(page.getByLabel("New repository")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "More about finance" })).toHaveCount(0);
    const homeTabs = page.getByRole("navigation", { name: "Home tabs" });
    await expect(homeTabs.getByRole("link", { name: "Repositories", exact: true })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expect(homeTabs.getByRole("link", { name: "Builds", exact: true })).toHaveCount(0);
    await expect(homeTabs.getByRole("link", { name: "Deployments", exact: true })).toBeVisible();
    const finance = section("finance");
    await expect(finance.getByRole("link", { name: "Two Columns", exact: true })).toHaveAttribute(
      "href",
      published("two-columns"),
    );
    await expect(finance.getByRole("link", { name: "Two Columns Short", exact: true })).toHaveAttribute(
      "href",
      published("two-columns-short"),
    );
    await expect(finance).not.toContainText("Two Columns by Bob");
    await expect(section("onboarding").getByRole("link", { name: "Your First Week", exact: true })).toHaveAttribute(
      "href",
      `${APP}/r/onboarding/two-columns-short/`,
    );
    await finance.getByRole("link", { name: /^finance/ }).click();
    await page.waitForURL(`${APP}/repositories/finance`);
    await expect(page.getByRole("link", { name: "Sign in" })).toHaveAttribute(
      "href",
      `/login?next=${encodeURIComponent("/repositories/finance")}`,
    );
    await expect(page.getByRole("button", { name: "More about finance" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Publish" })).toHaveCount(0);
    const tabs = page.getByRole("navigation", { name: "Repository tabs" });
    await expect(tabs.getByRole("link", { name: "Videos", exact: true })).toHaveAttribute("aria-current", "page");
    await expect(tabs.getByRole("link", { name: "Code", exact: true })).toHaveCount(0);
    await expect(tabs.getByRole("link", { name: "Branches", exact: true })).toHaveCount(0);
    await expect(tabs.getByRole("link", { name: "Builds", exact: true })).toHaveCount(0);
    await expect(tabs.getByRole("link", { name: "Deployments", exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "History", exact: true })).toHaveAttribute(
      "href",
      "/repositories/finance/commits/main",
    );
    const series = page.getByRole("region", { name: "Finance", exact: true });
    await expect(series.getByRole("heading", { name: "Finance" })).toBeVisible();
    await expect(series).toContainText("2 videos");
    await expect(series).not.toContainText("Two Columns by Bob");
    const video = series.getByRole("link", { name: /^Two Columns(?! Short)/ });
    await expect(video).toHaveAttribute("href", published("two-columns"));
    const opened = page.waitForRequest(`${APP}/r/finance/two-columns/`);
    await video.click();
    await opened;
    await page.waitForURL(new RegExp(`^${MEDIA}/s/[a-z2-7]+/two-columns/(?:\\?.*)?$`));
    await plays(page);

    // A reader gets 404, not 403, for the writer pages (builds, branches, code, actions, git views).
    for (const path of [
      "/builds",
      `/builds/finance@${base}`,
      "/repositories/finance/builds",
      "/repositories/finance/branches",
      "/repositories/finance/branches/bob/columns",
      "/repositories/finance/tree",
      "/repositories/finance/tree/main",
      "/repositories/finance/blob/main/aula.json",
      "/repositories/finance/commits/bob/columns",
      `/repositories/finance/commit/${commits["bob/columns"] ?? ""}`,
    ]) {
      const answer = await fetch(`${APP}${path}`, { redirect: "manual" });
      expect(answer.status, path).toBe(404);
    }
    // The reader pages of the deployments, and the history of main and its commits, are open.
    expect((await fetch(`${APP}/deployments`)).status).toBe(200);
    expect((await fetch(`${APP}/repositories/finance/deployments`)).status).toBe(200);
    expect((await fetch(`${APP}/repositories/finance/commits/main`)).status).toBe(200);
    expect((await fetch(`${APP}/repositories/finance/commit/${base}`)).status).toBe(200);
    expect((await action("/repositories", "POST", { name: "reader" })).status).toBe(404);
    expect((await action("/repositories/finance", "DELETE")).status).toBe(404);
    expect((await action("/repositories/finance/branches/bob/columns", "POST", { commit: base })).status).toBe(404);
    expect((await fetch(`${APP}/api/artifacts/namespaces/default/repos`)).status).toBe(404);

    // The link of a series with no video opens the page of its published videos.
    const link = await fetch(`${APP}/r/finance/`, { redirect: "manual" });
    expect(link.status).toBe(302);
    expect(link.headers.get("location")).toBe("/repositories/finance");

    // The description of a preview link for a reader has only the domain the reader can open: the
    // repository, with no branch and no build.
    const bob = commits["bob/columns"] ?? "";
    const previewLink = preview("bob/columns", "two-columns");
    const moved = await fetch(previewLink, { redirect: "manual" });
    const siteId = /^http:\/\/127\.0\.0\.1:8787\/s\/([a-z2-7]+)\//.exec(moved.headers.get("location") ?? "")?.[1];
    expect(siteId).toBeDefined();
    const description: unknown = await (await fetch(`${MEDIA}/s/${siteId ?? ""}/aula-host.json`)).json();
    expect(description).toMatchObject({
      trail: [{ label: "finance", href: `${APP}/repositories/finance` }],
      signIn: `${APP}/login?next=${encodeURIComponent(`${APP}/builds/finance@${bob}`)}`,
    });
  });

  await test.step("the web app signs in at Keycloak, and a repository shows its series", async () => {
    await page.goto(`${APP}/`);
    await page.getByRole("link", { name: "Sign in" }).click();
    // The app sends the browser to the issuer: Keycloak's sign-in page.
    await page.waitForURL((url) => url.href.startsWith(`${ISSUER}/protocol/openid-connect/auth`));
    await page.locator("#username").fill("alice");
    await page.locator("#password").fill("alice");
    await page.locator("#kc-login").click();
    await page.waitForURL(`${APP}/`);
    await expect(page.getByText("alice@example.com")).toBeVisible();
    const homeTabs = page.getByRole("navigation", { name: "Home tabs" });
    await expect(homeTabs.getByRole("link", { name: "Repositories", exact: true })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expect(homeTabs.getByRole("link", { name: "Builds", exact: true })).toBeVisible();
    await expect(homeTabs.getByRole("link", { name: "Deployments", exact: true })).toBeVisible();
    await section("finance")
      .getByRole("link", { name: /^finance/ })
      .click();
    await page.waitForURL(`${APP}/repositories/finance`);
    // The repository of finance is a series of two videos, and its main is published.
    const series = page.getByRole("region", { name: "Finance", exact: true });
    await expect(series.getByRole("heading", { name: "Finance" })).toBeVisible();
    await expect(series.getByRole("link", { name: /^Two Columns(?! Short)/ })).toHaveAttribute(
      "href",
      published("two-columns"),
    );
    await expect(series).toContainText("2 videos");
    // The reads of the git views need the writer's session: no session on a public install is a
    // reader, which gets 404.
    expect((await fetch(`${APP}/api/artifacts/namespaces/default/repos`)).status).toBe(404);
  });

  await test.step("a new person sees no Code tab or code diff until they turn on developer mode", async () => {
    const tabs = page.getByRole("navigation", { name: "Repository tabs" });
    await expect(tabs.getByRole("link", { name: "Code", exact: true })).toHaveCount(0);
    await page.goto(`${APP}/repositories/finance/branches/bob/columns`);
    await expect(page.getByRole("region", { name: "Code diff" })).toHaveCount(0);
    const bob = commits["bob/columns"] ?? "";
    // With developer mode off, a refused Publish names no commit.
    await expect(page.getByLabel("Review state")).toHaveText("No review yet");
    await page.getByRole("button", { name: "Publish" }).click();
    await expect(page.getByText("Approve the latest version first.", { exact: true })).toBeVisible();
    await page.goto(`${APP}/repositories/finance/commit/${bob}`);
    await expect(page.getByRole("region", { name: "Code diff" })).toHaveCount(0);

    // The profile menu shows who is signed in, with developer mode off.
    await page.getByRole("button", { name: "alice@example.com" }).click();
    const menu = page.getByRole("menu", { name: "Profile" });
    await expect(menu).toContainText("alice@example.com");
    const developer = menu.getByRole("switch", { name: "Developer mode" });
    await expect(developer).toHaveAttribute("aria-checked", "false");

    // Turning it on saves the preference and loads the page again: the code diff is there.
    const reloaded = page.waitForEvent("load");
    await developer.click();
    await reloaded;
    await expect(page.getByRole("region", { name: "Code diff" })).toBeVisible();

    // The repository page now has the Code tab too.
    await page.goto(`${APP}/repositories/finance`);
    await expect(tabs.getByRole("link", { name: "Code", exact: true })).toBeVisible();
  });

  await test.step("a person asks for changes, approves, and a new push is not approved", async () => {
    const carol = commits["carol/columns"] ?? "";
    await page.goto(`${APP}/repositories/finance/branches/carol/columns`);
    await page.getByRole("button", { name: "Ask for changes" }).click();
    await expect(page.getByLabel("Review state")).toHaveText(
      `Changes asked by alice@example.com at ${carol.slice(0, 4)}`,
    );
    expect((await listed("finance", "carol/columns")).split("\n")[0]).toContain(`(changes asked at ${carol})`);
    // The last verdict of a commit is its state.
    await page.getByRole("button", { name: "Approve" }).click();
    await expect(page.getByLabel("Review state")).toHaveText(`Approved by alice@example.com at ${carol.slice(0, 4)}`);
    expect((await listed("finance", "carol/columns")).split("\n")[0]).toContain(`(approved at ${carol})`);

    // Approve the published branch, then push a newer commit: developer mode shows its sha, and
    // without developer mode the page speaks of versions.
    await page.goto(`${APP}/repositories/finance/branches/maria/two-columns`);
    await page.getByRole("button", { name: "Approve" }).click();
    await expect(page.getByLabel("Review state")).toHaveText(`Approved by alice@example.com at ${base.slice(0, 4)}`);
    gitOk(work, "switch", "maria/two-columns");
    await writeFile(join(work, "review.txt"), "a newer version\n");
    gitOk(work, "add", "review.txt");
    gitOk(work, "commit", "-m", "a newer version");
    gitOk(work, "push", "origin", "maria/two-columns");
    const newer = gitOk(work, "rev-parse", "HEAD");
    await expect
      .poll(async () => (await listed("finance", "maria/two-columns")).split("\n")[0])
      .toContain(`@${newer} `);
    await page.goto(`${APP}/repositories/finance/branches/maria/two-columns`);
    await expect(page.getByLabel("Review state")).toHaveText(
      `Approved at ${base.slice(0, 4)}. 1 newer commit is not approved.`,
    );
    // Developer mode off: no sha, and the sentence of versions.
    await page.getByRole("button", { name: "alice@example.com" }).click();
    let menu = page.getByRole("menu", { name: "Profile" });
    let reloaded = page.waitForEvent("load");
    await menu.getByRole("switch", { name: "Developer mode" }).click();
    await reloaded;
    const state = page.getByLabel("Review state");
    await expect(state).toHaveText("Approved. A newer version is not approved.");
    await expect(state).not.toContainText(base.slice(0, 4));
    // Developer mode on again, for the code views of later steps.
    await page.getByRole("button", { name: "alice@example.com" }).click();
    menu = page.getByRole("menu", { name: "Profile" });
    reloaded = page.waitForEvent("load");
    await menu.getByRole("switch", { name: "Developer mode" }).click();
    await reloaded;
    await expect(page.getByLabel("Review state")).toHaveText(
      `Approved at ${base.slice(0, 4)}. 1 newer commit is not approved.`,
    );
  });

  await test.step("builds and deployments list the builds and publishes, and link to each other and to the repository", async () => {
    const broken = commits["broken"] ?? "";
    const onboardBuild = `onboarding@${firstWeek}`;
    await page.goto(`${APP}/builds`);
    const passedRow = page
      .getByRole("row")
      .filter({ hasText: base.slice(0, 7) })
      .filter({ hasText: "finance" });
    await expect(passedRow).toContainText("check passed");
    await expect(passedRow.getByRole("link", { name: "finance", exact: true })).toHaveAttribute(
      "href",
      "/repositories/finance",
    );
    await expect(passedRow.getByRole("link", { name: "maria/two-columns", exact: true })).toHaveAttribute(
      "href",
      "/repositories/finance/branches/maria/two-columns",
    );
    await expect(passedRow.getByRole("link", { name: base.slice(0, 7) })).toHaveAttribute(
      "href",
      `/builds/finance@${base}`,
    );
    const passedDeploymentHref = await passedRow.getByRole("link", { name: "published" }).getAttribute("href");
    expect(passedDeploymentHref).toMatch(/^\/deployments\/\d+$/);
    const failedRow = page.getByRole("row").filter({ hasText: broken.slice(0, 7) });
    await expect(failedRow).toContainText("check failed");
    await expect(failedRow).toContainText("aula check");

    // The page of a failing build shows its step and its errors from R2.
    await failedRow.getByRole("link", { name: broken.slice(0, 7) }).click();
    await page.waitForURL(`${APP}/builds/finance@${broken}`);
    await expect(page.getByText("check failed").first()).toBeVisible();
    await expect(page.locator("dl").getByText("aula check", { exact: true })).toBeVisible();
    await expect(page.locator("pre")).toContainText("a broken chapter");
    await expect(page.locator("dl").getByRole("link", { name: "finance", exact: true })).toHaveAttribute(
      "href",
      "/repositories/finance",
    );

    // A passed build links to its videos and to its deployment.
    await page.goto(`${APP}/builds/finance@${base}`);
    await expect(page.getByRole("link", { name: "Two Columns", exact: true })).toHaveAttribute(
      "href",
      preview("maria/two-columns", "two-columns"),
    );
    await expect(page.getByRole("link", { name: /Deployment #\d+ \(published\)/ })).toHaveAttribute(
      "href",
      passedDeploymentHref ?? "",
    );

    // The deployments list shows who published, how and when, with links to the repository, the
    // deployment and the build.
    await page.goto(`${APP}/deployments`);
    const onboard = page.getByRole("row").filter({ hasText: "onboarding" });
    await expect(onboard).toContainText("alice@example.com");
    await expect(onboard).toContainText("mcp");
    await expect(onboard.getByRole("link", { name: "onboarding", exact: true })).toHaveAttribute(
      "href",
      "/repositories/onboarding",
    );
    await expect(onboard.getByRole("link", { name: "build", exact: true })).toHaveAttribute(
      "href",
      `/builds/${onboardBuild}`,
    );
    const deploymentLink = onboard.getByRole("link", { name: firstWeek.slice(0, 7), exact: true });
    const deploymentHref = await deploymentLink.getAttribute("href");
    expect(deploymentHref).toMatch(/^\/deployments\/\d+$/);
    await deploymentLink.click();
    await page.waitForURL(`${APP}${deploymentHref ?? ""}`);
    await expect(page.locator("dl").getByText("alice@example.com", { exact: true })).toBeVisible();
    await expect(page.locator("dl").getByText("mcp", { exact: true })).toBeVisible();
    const publishedLink = page.getByRole("link", { name: "Your First Week", exact: true });
    await expect(publishedLink).toHaveAttribute("href", `${APP}/r/onboarding/two-columns-short/`);
    await page.getByRole("link", { name: "build", exact: true }).click();
    await page.waitForURL(`${APP}/builds/${onboardBuild}`);
    await expect(page.getByRole("link", { name: /Deployment #\d+ \(published\)/ })).toHaveAttribute(
      "href",
      deploymentHref ?? "",
    );
  });

  await test.step("a signed-in preview link has the top bar with the repository, branch, build and video", async () => {
    const bob = commits["bob/columns"] ?? "";
    const link = preview("bob/columns", "two-columns");
    await page.goto(link);
    await page.waitForURL(new RegExp(`^${MEDIA}/s/[a-z2-7]+/two-columns/(?:\\?.*)?$`));
    await plays(page);
    const bar = page.locator(".aula-top-bar");
    await expect(bar).toBeVisible();
    await expect(bar.getByText("alice@example.com")).toBeVisible();
    await expect(bar.getByRole("link", { name: "aula-cloud", exact: true })).toHaveAttribute("href", `${APP}/`);
    await expect(bar.getByRole("link", { name: "finance", exact: true })).toHaveAttribute(
      "href",
      `${APP}/repositories/finance`,
    );
    await expect(bar.getByRole("link", { name: "bob/columns", exact: true })).toHaveAttribute(
      "href",
      `${APP}/repositories/finance/branches/bob/columns`,
    );
    await expect(bar.getByRole("link", { name: bob.slice(0, 7), exact: true })).toHaveAttribute(
      "href",
      `${APP}/builds/finance@${bob}`,
    );
    await expect(bar.locator('[aria-current="page"]')).toHaveText("Two Columns by Bob");
    await bar.getByRole("link", { name: "finance", exact: true }).click();
    await page.waitForURL(`${APP}/repositories/finance`);
  });

  await test.step("a repository has Videos, Code and Branches tabs: its video plays, its files open and a branch is listed", async () => {
    const tabs = page.getByRole("navigation", { name: "Repository tabs" });
    await expect(tabs.getByRole("link", { name: "Videos", exact: true })).toHaveAttribute("aria-current", "page");
    await expect(tabs.getByRole("link", { name: "Code", exact: true })).toBeVisible();
    await expect(tabs.getByRole("link", { name: "Branches", exact: true })).toBeVisible();
    await expect(tabs.getByRole("link", { name: "Builds", exact: true })).toHaveAttribute(
      "href",
      "/repositories/finance/builds",
    );
    await expect(tabs.getByRole("link", { name: "Deployments", exact: true })).toHaveAttribute(
      "href",
      "/repositories/finance/deployments",
    );

    // A video of the Videos tab plays at its published link.
    const series = page.getByRole("region", { name: "Finance", exact: true });
    const video = series.getByRole("link", { name: /^Two Columns(?! Short)/ });
    const opened = page.waitForRequest(`${APP}/r/finance/two-columns/`);
    await video.click();
    await opened;
    await page.waitForURL(new RegExp(`^${MEDIA}/s/[a-z2-7]+/two-columns/(?:\\?.*)?$`));
    await plays(page);

    // The Code tab shows the files of main, and a file opens at its blob URL.
    await page.goto(`${APP}/repositories/finance`);
    await tabs.getByRole("link", { name: "Code", exact: true }).click();
    await page.waitForURL(`${APP}/repositories/finance/tree`);
    await expect(page.getByRole("tab", { name: /Compare/ })).toHaveCount(0);
    const file = page.getByRole("treeitem", { name: "aula.json", exact: true });
    await expect(file).toBeVisible();
    await file.click();
    await page.waitForURL(`${APP}/repositories/finance/blob/main/aula.json`);
    await expect(page.getByRole("region", { name: "Contents of aula.json" })).toContainText('"entry": "./index.ts"');
    await page.reload();
    await expect(page).toHaveURL(`${APP}/repositories/finance/blob/main/aula.json`);
    await expect(page.getByRole("region", { name: "Contents of aula.json" })).toContainText('"entry": "./index.ts"');

    // The Branches tab lists the branches of the test, with their check.
    await tabs.getByRole("link", { name: "Branches", exact: true }).click();
    await page.waitForURL(`${APP}/repositories/finance/branches`);
    await expect(page.getByRole("row").filter({ hasText: "bob/columns" })).toBeVisible();
  });

  await test.step("the front page lists the published videos of each repository, and one plays", async () => {
    await page.goto(`${APP}/`);
    await page.getByRole("button", { name: "Create", exact: true }).click();
    await page.getByLabel("New repository").fill("safety");
    await page.getByRole("button", { name: "Create repository" }).click();
    await page.waitForURL(`${APP}/repositories/safety`);
    await expect(page.getByText("No videos yet")).toBeVisible();
    expect((await tool(bearer, "list", {})).text).toContain("safety: no branch");

    await page.goto(`${APP}/`);
    const finance = section("finance");
    await expect(finance.getByRole("link", { name: "Two Columns", exact: true })).toHaveAttribute(
      "href",
      published("two-columns"),
    );
    await expect(finance.getByRole("link", { name: "Two Columns Short", exact: true })).toHaveAttribute(
      "href",
      published("two-columns-short"),
    );
    const firstWeekLink = section("onboarding").getByRole("link", { name: "Your First Week", exact: true });
    await expect(firstWeekLink).toHaveAttribute("href", `${APP}/r/onboarding/two-columns-short/`);
    await expect(section("finance")).toContainText("2 videos");
    await expect(section("onboarding")).toContainText("1 video");
    await expect(section("safety")).toContainText("No videos yet");
    // The front page as a person sees it, on a desktop and on a phone.
    for (const [width, height] of [
      [1280, 800],
      [390, 844],
    ] as const) {
      await page.setViewportSize({ width, height });
      await test.info().attach(`front page ${String(width)}`, {
        body: await page.screenshot({ fullPage: true }),
        contentType: "image/png",
      });
    }
    await page.setViewportSize({ width: 1280, height: 720 });
    // The click opens the published link, which sends the browser to the site of main.
    const opened = page.waitForRequest(`${APP}/r/onboarding/two-columns-short/`);
    await firstWeekLink.click();
    await opened;
    await page.waitForURL(new RegExp(`^${MEDIA}/s/[a-z2-7]+/two-columns-short/(?:\\?.*)?$`));
    await plays(page);
  });

  await test.step("a push that names main is refused as a whole", async () => {
    const protectedMain = "(main is protected: push a branch, then publish)";
    // A commit that main does not have, so that each push changes main.
    gitOk(work, "switch", "-c", "dave/rates", base);
    await writeFile(join(work, "rates.txt"), "5%\n");
    gitOk(work, "add", ".");
    gitOk(work, "commit", "-m", "rates");
    const toMain = git(work, "push", "origin", "HEAD:main");
    expect(toMain.status).not.toBe(0);
    expect(toMain.output).toContain(`! [remote rejected] HEAD -> main ${protectedMain}`);
    const deleteMain = git(work, "push", "origin", ":main");
    expect(deleteMain.status).not.toBe(0);
    expect(deleteMain.output).toContain(`! [remote rejected] main ${protectedMain}`);
    const both = git(work, "push", "origin", "dave/rates", "HEAD:main");
    expect(both.status).not.toBe(0);
    expect(both.output).toContain(`! [remote rejected] HEAD -> main ${protectedMain}`);
    expect(both.output).toContain("! [remote rejected] dave/rates -> dave/rates (the push names main");
    expect(gitOk(work, "ls-remote", "origin", "refs/heads/dave/rates")).toBe("");
    expect(main()).toBe(base);
  });

  await test.step("a branch shows its check, its code diff, and its video beside the video of main", async () => {
    const bob = commits["bob/columns"] ?? "";
    await page.goto(`${APP}/repositories/finance/branches`);
    const row = page.getByRole("row").filter({ hasText: "bob/columns" });
    await expect(row).toContainText("Alice");
    await expect(row).toContainText(bob.slice(0, 7));
    await expect(row).toContainText("check passed");
    await expect(page.getByRole("row").filter({ hasText: "broken" })).toContainText("check failed");
    await row.getByRole("link", { name: "bob/columns" }).click();
    await page.waitForURL(`${APP}/repositories/finance/branches/bob/columns`);
    await expect(page.getByText(bob.slice(0, 7))).toBeVisible();
    await expect(page.getByText("check passed")).toBeVisible();
    const diff = page.getByRole("region", { name: "Code diff" });
    await expect(diff).toContainText(COLUMNS);
    await expect(diff).toContainText("Two Columns by Bob");
    await expect(page.locator('iframe[title="two-columns on main"]')).toHaveAttribute("src", published("two-columns"));
    await expect(page.locator('iframe[title="two-columns on bob/columns"]')).toHaveAttribute(
      "src",
      preview("bob/columns", "two-columns"),
    );
    const framed = page.frameLocator('iframe[title="two-columns on bob/columns"]');
    await expect(framed.locator(".aula-top-bar")).toHaveCount(0);
    await plays(framed);
  });

  await test.step("a branch history shows two commits with their builds, and a commit shows its diff and videos", async () => {
    const bob = commits["bob/columns"] ?? "";
    await page.goto(`${APP}/repositories/finance/branches/bob/columns`);
    await page.getByRole("link", { name: "History", exact: true }).click();
    await page.waitForURL(`${APP}/repositories/finance/commits/bob/columns`);
    const rows = page.getByRole("list", { name: "Commits" }).getByRole("listitem");
    await expect(rows).toHaveCount(2);
    const latest = rows.filter({ hasText: "bob/columns" });
    await expect(latest).toContainText("Alice");
    await expect(latest).toContainText(bob.slice(0, 7));
    await expect(latest).toContainText("check passed");
    const parent = rows.filter({ hasText: "two columns" });
    await expect(parent).toContainText(base.slice(0, 7));
    await expect(parent).toContainText("check passed");
    await latest.getByRole("link").click();
    await page.waitForURL(`${APP}/repositories/finance/commit/${bob}`);
    await expect(page.getByRole("heading", { name: "bob/columns", exact: true })).toBeVisible();
    await expect(page.getByText("check passed")).toBeVisible();
    const diff = page.getByRole("region", { name: "Code diff" });
    await expect(diff).toContainText(COLUMNS);
    await expect(diff).toContainText("Two Columns by Bob");
    await expect(page.getByRole("link", { name: "Two Columns by Bob", exact: true })).toHaveAttribute(
      "href",
      preview("bob/columns", "two-columns"),
    );
    await page.goto(`${APP}/repositories/finance/branches/bob/columns`);
  });

  await test.step("Publish in the web app needs approval, moves main to the branch, and deletes its verdicts", async () => {
    const bob = commits["bob/columns"] ?? "";
    await page.getByRole("button", { name: "Publish" }).click();
    await expect(page.getByText(`Approve ${bob.slice(0, 4)} first.`, { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Approve" }).click();
    await expect(page.getByLabel("Review state")).toHaveText(`Approved by alice@example.com at ${bob.slice(0, 4)}`);
    await page.getByRole("button", { name: "Publish" }).click();
    await page.waitForURL(`${APP}/repositories/finance`);
    expect(main()).toBe(bob);
    // Publish deletes the verdicts of the branch, and writes the new head of main to D1.
    const gone = d1Rows(
      app,
      "SELECT COUNT(*) AS count FROM verdicts WHERE repository = 'finance' AND branch = 'bob/columns'",
    );
    expect(Number(gone[0]?.["count"])).toBe(0);
    const head = d1Rows(app, "SELECT \"commit\" AS commit FROM heads WHERE repository = 'finance' AND branch = 'main'");
    expect(head[0]?.["commit"]).toBe(bob);
    await expect(page.getByRole("link", { name: /^Two Columns by Bob\b/ })).toHaveAttribute(
      "href",
      published("two-columns"),
    );
    expect(await title("two-columns")).toBe("Two Columns by Bob");
    await page.goto(`${APP}/`);
    await expect(section("finance").getByRole("link", { name: "Two Columns by Bob", exact: true })).toHaveAttribute(
      "href",
      published("two-columns"),
    );

    // The publish from the web app is a deployment with the user and via web; the published link
    // shows "published", which links to that deployment.
    await page.goto(`${APP}/deployments`);
    const row = page
      .getByRole("row")
      .filter({ hasText: bob.slice(0, 7) })
      .filter({ hasText: "finance" });
    await expect(row).toContainText("alice@example.com");
    await expect(row).toContainText("web");
    const deploymentHref = await row.getByRole("link", { name: bob.slice(0, 7), exact: true }).getAttribute("href");
    expect(deploymentHref).toMatch(/^\/deployments\/\d+$/);
    await page.goto(published("two-columns"));
    await page.waitForURL(new RegExp(`^${MEDIA}/s/[a-z2-7]+/two-columns/(?:\\?.*)?$`));
    await plays(page);
    const bar = page.locator(".aula-top-bar");
    await expect(bar.getByRole("link", { name: "published", exact: true })).toHaveAttribute(
      "href",
      `${APP}${deploymentHref ?? ""}`,
    );
    await expect(bar.locator('[aria-current="page"]')).toHaveText("Two Columns by Bob");
    await bar.getByRole("link", { name: "published", exact: true }).click();
    await page.waitForURL(`${APP}${deploymentHref ?? ""}`);
    await expect(page.getByText(/^Deployment #\d+$/).first()).toBeVisible();
  });

  await test.step("two branches that changed different videos both publish: the second merges", async () => {
    const bob = commits["bob/columns"] ?? "";
    const alice = commits["alice/short"] ?? "";
    // The verdicts were deleted by the web publish: MCP publish needs a new approval.
    expect((await tool(bearer, "publish", { repository: "finance", commit: bob })).refused).toBe(true);
    await verdictAs(session, "finance", "bob/columns", bob, "approved");
    expect((await tool(bearer, "publish", { repository: "finance", commit: bob })).text).toBe(
      [`main of finance is ${bob}`, published("two-columns"), published("two-columns-short")].join("\n"),
    );
    await verdictAs(session, "finance", "alice/short", alice, "approved");
    const merged = await tool(bearer, "publish", { repository: "finance", commit: alice });
    expect(merged.refused, merged.text).toBe(false);
    const merge = main();
    expect(merged.text).toBe(
      [
        `main of finance is ${merge} (${alice} merged with main)`,
        published("two-columns"),
        published("two-columns-short"),
      ].join("\n"),
    );
    gitOk(work, "fetch", "origin", "main");
    expect(gitOk(work, "rev-list", "--parents", "-n", "1", merge)).toBe(`${merge} ${bob} ${alice}`);
    expect(await title("two-columns")).toBe("Two Columns by Bob");
    expect(await title("two-columns-short")).toBe("Two Columns Short by Alice");
    const [mainLine, mainSteps] = (await listed("finance", "main")).split("\n");
    expect(mainLine).toBe(`  main @${merge}: ${published("two-columns")} ${published("two-columns-short")}`);
    // The build of the merge has a step more: the merge.
    expect(mainSteps).toMatch(/^ {4}wait \d+ s · Container start \d+ s · git checkout \d+ s · merge \d+ s · npm ci /);
  });

  await test.step("two branches that changed the same line conflict", async () => {
    const merge = main();
    const carol = await tool(bearer, "publish", { repository: "finance", commit: commits["carol/columns"] ?? "" });
    expect(carol.refused).toBe(true);
    expect(carol.text).toContain(`conflicts with main (${merge}) in ${COLUMNS}`);
    expect(main()).toBe(merge);
  });

  await test.step("a branch build keeps its snapshot and diff against the merge base with main", async () => {
    const previousMain = main();
    const seen = (await listed("finance", "maria/two-columns")).split("\n");
    expect(seen[0]).toContain(`@${gitOk(work, "rev-parse", "maria/two-columns")} `);
    // A first branch from main changes one say of one video.
    gitOk(work, "fetch", "origin", "main");
    gitOk(work, "switch", "-c", "diff/first", previousMain);
    await edit(SHORT, "say`Two Columns Short by Alice`", "say`Two Columns Short by Diff One`");
    gitOk(work, "add", ".");
    gitOk(work, "commit", "-m", "diff one");
    gitOk(work, "push", "origin", "diff/first");
    const first = gitOk(work, "rev-parse", "HEAD");
    commits["diff/first"] = first;
    await expect
      .poll(
        async () => {
          const line = (await listed("finance", "diff/first")).split("\n")[0] ?? "";
          return line.includes(": building") ? "" : line;
        },
        { timeout: 180_000, intervals: [2000] },
      )
      .toContain(`@${first} `);
    const snapshot = r2Json(app, `builds/finance/${first}.snapshot.json`);
    expect(Reflect.get(Object(snapshot), "aula")).toEqual(expect.any(String));
    const diff = r2Json(app, `builds/finance/${first}.diff.json`);
    expect(Reflect.get(Object(diff), "base")).toBe(previousMain);
    const videos = Reflect.get(Object(diff), "videos");
    expect(Array.isArray(videos)).toBe(true);
    const list = Array.isArray(videos) ? videos.map((video) => Object(video)) : [];
    const shortVideo = list.find((video) => Reflect.get(video, "id") === "two-columns-short");
    const columns = list.find((video) => Reflect.get(video, "id") === "two-columns");
    expect(Reflect.get(Object(shortVideo), "state")).toBe("changed");
    expect(Reflect.get(Object(columns), "state")).toBe("same");
    const chapters = Reflect.get(Object(shortVideo), "chapters");
    const changed = Array.isArray(chapters)
      ? chapters.filter((chapter) => Reflect.get(Object(chapter), "state") === "changed")
      : [];
    expect(changed).toHaveLength(1);
    const timeline = Reflect.get(Object(changed[0]), "timeline");
    expect(typeof timeline).toBe("string");
    expect(timeline).toContain("-say   Two Columns Short by Alice.");
    expect(timeline).toContain("+say   Two Columns Short by Diff One.");
    const [firstLine, firstChanges] = (await listed("finance", "diff/first")).split("\n");
    expect(firstLine).toContain(`@${first} `);
    expect(firstChanges).toBe("    changes 1 video, 1 chapter");

    // Publish it, then a second branch from the new main changes another say: its diff has only
    // its own change.
    await verdictAs(session, "finance", "diff/first", first, "approved");
    const publishedFirst = await tool(bearer, "publish", { repository: "finance", commit: first });
    expect(publishedFirst.refused, publishedFirst.text).toBe(false);
    expect(main()).toBe(first);
    gitOk(work, "switch", "-c", "diff/second", first);
    await edit(COLUMNS, "say`Two Columns by Bob`", "say`Two Columns by Diff Two`");
    gitOk(work, "add", ".");
    gitOk(work, "commit", "-m", "diff two");
    gitOk(work, "push", "origin", "diff/second");
    const second = gitOk(work, "rev-parse", "HEAD");
    commits["diff/second"] = second;
    await expect
      .poll(
        async () => {
          const line = (await listed("finance", "diff/second")).split("\n")[0] ?? "";
          return line.includes(": building") ? "" : line;
        },
        { timeout: 180_000, intervals: [2000] },
      )
      .toContain(`@${second} `);
    const secondDiff = r2Json(app, `builds/finance/${second}.diff.json`);
    expect(Reflect.get(Object(secondDiff), "base")).toBe(first);
    const secondVideos = Reflect.get(Object(secondDiff), "videos");
    const secondList = Array.isArray(secondVideos) ? secondVideos.map((video) => Object(video)) : [];
    expect(Reflect.get(Object(secondList.find((video) => Reflect.get(video, "id") === "two-columns")), "state")).toBe(
      "changed",
    );
    expect(
      Reflect.get(Object(secondList.find((video) => Reflect.get(video, "id") === "two-columns-short")), "state"),
    ).toBe("same");
    const [secondLine, secondChanges] = (await listed("finance", "diff/second")).split("\n");
    expect(secondLine).toContain(`@${second} `);
    expect(secondChanges).toBe("    changes 1 video, 1 chapter");
  });

  await test.step("the web app deletes a branch and archives a repository", async () => {
    const brokenVerdicts = d1Rows(
      app,
      "SELECT COUNT(*) AS count FROM verdicts WHERE repository = 'finance' AND branch = 'broken'",
    );
    expect(Number(brokenVerdicts[0]?.["count"])).toBeGreaterThan(0);
    await page.goto(`${APP}/repositories/finance/branches`);
    await page.getByRole("button", { name: "Delete broken" }).click();
    await expect(page.getByRole("link", { name: "broken" })).toBeHidden();
    expect(gitOk(work, "ls-remote", "origin", "refs/heads/broken")).toBe("");
    expect(gitOk(work, "ls-remote", "origin", "refs/heads/egress")).not.toBe("");
    // The delete removed the branch head and its verdicts from D1.
    const brokenHeads = d1Rows(
      app,
      "SELECT COUNT(*) AS count FROM heads WHERE repository = 'finance' AND branch = 'broken'",
    );
    expect(Number(brokenHeads[0]?.["count"])).toBe(0);
    const brokenGone = d1Rows(
      app,
      "SELECT COUNT(*) AS count FROM verdicts WHERE repository = 'finance' AND branch = 'broken'",
    );
    expect(Number(brokenGone[0]?.["count"])).toBe(0);

    await page.goto(`${APP}/`);
    // Archive then Cancel keeps the repository.
    await page.getByRole("button", { name: "More about onboarding" }).click();
    await page.getByRole("menuitem", { name: "Archive" }).click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog.getByRole("heading", { name: "Archive onboarding?" })).toBeVisible();
    await expect(dialog).toContainText(
      "Its videos stop playing, and nobody can push to it. Type the name of the repository to confirm.",
    );
    const archiveButton = dialog.getByRole("button", { name: "Archive repository" });
    await expect(archiveButton).toBeDisabled();
    await dialog.getByRole("textbox").fill("onboardin");
    await expect(archiveButton).toBeDisabled();
    await dialog.getByRole("textbox").fill("onboarding");
    await expect(archiveButton).toBeEnabled();
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
    await expect(section("onboarding")).toBeVisible();
    expect((await tool(bearer, "list", {})).text).toContain("onboarding");

    // Archive with the name hides the repository from the pages and the MCP tools, refuses its
    // links, pushes and publishes, and refuses a new repository with its name.
    await page.getByRole("button", { name: "More about onboarding" }).click();
    await page.getByRole("menuitem", { name: "Archive" }).click();
    const archiveDialog = page.getByRole("alertdialog");
    await archiveDialog.getByRole("textbox").fill("onboarding");
    await archiveDialog.getByRole("button", { name: "Archive repository" }).click();
    await page.waitForURL(`${APP}/`);
    await expect(section("onboarding")).toBeHidden();
    await expect(section("finance")).toBeVisible();
    expect((await tool(bearer, "list", {})).text).not.toContain("onboarding");
    const archived = d1Rows(
      app,
      "SELECT repository, archived_by, archived FROM archived_repositories WHERE repository = 'onboarding'",
    );
    expect(archived).toHaveLength(1);
    expect(archived[0]?.["archived_by"]).toBe("alice@example.com");
    expect(String(archived[0]?.["archived"])).not.toBe("");

    // Its pages and links give 404, and the MCP tools show, remote and publish refuse it.
    const archivedPage = await fetch(`${APP}/repositories/onboarding`, {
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
    const refusedPublish = await tool(bearer, "publish", { repository: "onboarding", commit: firstWeek });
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
    const duplicate = await actionAs(session, "/repositories", "POST", { name: "onboarding" });
    expect(duplicate.status).toBe(200);
    expect(await duplicate.text()).toContain("the repository onboarding is archived");
    expect((await tool(bearer, "list", {})).text).not.toContain("onboarding");
  });

  await test.step("a repository that pins an older aula builds, shows the warning, and Publish still succeeds", async () => {
    const older = "0.38.0";
    const warning = `Made with aula ${older}. This app is on ${version}, so this video misses newer player features. Update @beff/aula-cli to ${version}.`;
    const olderFolder = join(temp.path, "older-aula");
    await mkdir(olderFolder, { recursive: true });
    const current = await aulaCli;
    const olderAula = await packedAt(current.aula, olderFolder, "aula", older, false);
    const olderCli = await packedAt(current.cli, olderFolder, "aula-cli", older, false);
    const olderPlayer = await packedAt(packed.player, olderFolder, "aula-player", older, true);
    await cloud.registry.serve(older, olderPlayer);
    const olderHosted = await hostPacked(app, new URL(hostedUrl).origin, { aula: olderAula, cli: olderCli });
    const olderSource = await testRepository(temp.path, olderHosted, "legacy", ONBOARDING);
    const remote = await remoteGit(bearer, "legacy");
    const legacy = join(temp.path, "legacy");
    gitShellOk(temp.path, remote.command);
    await cp(olderSource, legacy, { recursive: true });
    gitOk(legacy, "switch", "-c", "old");
    gitOk(legacy, "add", ".");
    gitOk(legacy, "commit", "-m", "older aula");
    gitOk(legacy, "push", "origin", "old");
    const olderCommit = gitOk(legacy, "rev-parse", "HEAD");
    await expect
      .poll(
        async () => {
          const line = await listed("legacy", "old");
          return line.includes(": building") ? "" : line;
        },
        { timeout: 180_000, intervals: [2000] },
      )
      .toContain(`${APP}/r/legacy/@${olderCommit}/two-columns-short/`);
    const olderList = await listed("legacy", "old");
    expect(olderList).toContain(`aula ${older} (the app is on ${version})`);
    expect(olderList).toContain(`${APP}/r/legacy/@${olderCommit}/two-columns-short/`);

    const branchHtml = await writerHtml(session, "/repositories/legacy/branches/old");
    expect(branchHtml).toContain(warning);
    expect(branchHtml).toContain("Publish");
    const commitHtml = await writerHtml(session, `/repositories/legacy/commit/${olderCommit}`);
    expect(commitHtml).toContain(warning);

    await page.goto(`${APP}/repositories/legacy/branches/old`);
    await expect(page.getByText(warning)).toBeVisible();
    await expect(page.getByRole("button", { name: "Publish" })).toBeEnabled();

    const link = `${APP}/r/legacy/@${olderCommit}/two-columns-short/`;
    await using chat = { page: await page.context().newPage(), [Symbol.asyncDispose]: () => chat.page.close() };
    const { view } = await showInHost(chat.page, bearer, [link]);
    const card = view.getByRole("article");
    await expect(card).toContainText(warning);
    await expect(card.getByRole("button", { name: "Publish" })).toBeEnabled();

    await verdictAs(session, "legacy", "old", olderCommit, "approved");
    const publishedOlder = await tool(bearer, "publish", { repository: "legacy", commit: olderCommit });
    expect(publishedOlder.refused, publishedOlder.text).toBe(false);
    expect(publishedOlder.text).toContain(`${APP}/r/legacy/two-columns-short/`);
    const played = await page.goto(`${APP}/r/legacy/two-columns-short/`);
    expect(played?.ok()).toBe(true);
    await plays(page);
    await expect(page.getByText("Made with aula")).toHaveCount(0);

    const currentSource = await testRepository(temp.path, hosted, "legacy-now", ONBOARDING);
    await cp(join(currentSource, "package.json"), join(legacy, "package.json"));
    await cp(join(currentSource, "package-lock.json"), join(legacy, "package-lock.json"));
    gitOk(legacy, "add", ".");
    gitOk(legacy, "commit", "-m", "aula of the app");
    gitOk(legacy, "push", "origin", "old");
    const nowCommit = gitOk(legacy, "rev-parse", "HEAD");
    await expect
      .poll(
        async () => {
          const line = await listed("legacy", "old");
          return line.includes(": building") || !line.includes(`@${nowCommit} `) ? "" : line;
        },
        { timeout: 180_000, intervals: [2000] },
      )
      .toContain(`${APP}/r/legacy/@${nowCommit}/two-columns-short/`);
    const nowList = await listed("legacy", "old");
    expect(nowList).not.toContain(`aula ${older} (the app is on ${version})`);
    expect(nowList).toContain(`${APP}/r/legacy/@${nowCommit}/two-columns-short/`);
    const nowHtml = await writerHtml(session, "/repositories/legacy/branches/old");
    expect(nowHtml).not.toContain("Made with aula");
  });

  await test.step("Sign out ends the session at Keycloak too", async () => {
    await page.getByRole("button", { name: "alice@example.com" }).click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    // Keycloak asks to confirm a sign-out that has no ID token, then comes back to the app, which
    // has no session: it shows the published videos as a reader.
    await page.locator("#kc-logout").click();
    await page.waitForURL(`${APP}/`);
    await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Sign out" })).toHaveCount(0);
    await expect(page.getByText("alice@example.com")).toHaveCount(0);
  });

  await test.step("a private install sends every link to sign-in, and the media origin refuses a direct request", async () => {
    const previewLocation = await fetch(preview("maria/two-columns", "two-columns"), { redirect: "manual" });
    const site = /\/s\/([a-z2-7]+)\//.exec(previewLocation.headers.get("location") ?? "")?.[1] ?? "";
    expect(site).not.toBe("");
    await setDevVar(app, "VISIBILITY", "private");
    // Wrangler dev reads .dev.vars again when the config changes: no second startup and Docker
    // pull of a Container image.
    const config = join(app, GENERATED_CONFIG);
    await utimes(config, new Date(), new Date());
    await expect
      .poll(
        async () => {
          const answer = await fetch(published("two-columns"), { redirect: "manual" });
          return answer.headers.get("location")?.startsWith("/login?next=") ?? false;
        },
        { timeout: 30_000 },
      )
      .toBe(true);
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
    for (const path of [`/s/${site}/two-columns/`, `/s/${site}/two-columns/aula-bundle.json`, "/s/nosuchlinkxx/"]) {
      expect((await fetch(`${MEDIA}${path}`)).status, path).toBe(403);
    }
  });

  await test.step("a private install: a member signs in at a video link, and each link plays", async () => {
    await page.goto(published("two-columns"));
    await page.waitForURL((url) => url.href.startsWith(`${ISSUER}/protocol/openid-connect/auth`));
    await page.locator("#username").fill("alice");
    await page.locator("#password").fill("alice");
    await page.locator("#kc-login").click();
    await page.waitForURL(new RegExp(`^${MEDIA}/s/[a-z2-7]+/two-columns/`));
    await plays(page);
    await page.goto(preview("maria/two-columns", "two-columns"));
    await page.waitForURL(new RegExp(`^${MEDIA}/s/[a-z2-7]+/`));
    await plays(page);
    // The branch page frames the media origin from the app origin: the grant's cookie works in
    // that cross-site iframe too.
    await page.goto(`${APP}/repositories/finance/branches/bob/columns`);
    await plays(page.frameLocator('iframe[title="two-columns on bob/columns"]'));
  });
});
