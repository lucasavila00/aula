import { execFileSync, spawn, spawnSync, type SpawnOptions } from "node:child_process";
import { createHmac } from "node:crypto";
import { once } from "node:events";
import { cp, mkdir, mkdtempDisposable, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import { expect, test } from "@playwright/test";

import { plays } from "../host-page.ts";
import { FIXTURES_SITE } from "../sites.ts";

// aula-cloud end to end, as a company runs it: `aula-cloud init --language en` from the packed
// @beff/aula-cloud, the player line of its package.json changed to the packed @beff/aula-player of
// this checkout (no player of this version is on npm), `npm install`, the hosted files of English
// put into the local R2 from the site of the fixtures (so the copy step of `npm run dev` downloads
// nothing), and `npm run dev` (Wrangler, on this machine, with its Containers in Docker). The
// tokens come from a real Keycloak (Docker, the realms of ../keycloak/). Through the MCP tool
// `upload` the test sends sites of `aula site` (the site of the fixtures, with one video each),
// checks each refusal, and Playwright plays a link. Then real `git` pushes a root of two videos of
// the fixtures (with the packed aula and CLI in vendor/) to branches through the git URL of
// `remote`. Each push is built in a Container: the test plays a preview link of `list`, sees the
// errors of a broken commit and of a root of another language, the requests that code in the
// Container can make, and `publish` (the first main, a fast-forward, a merge and a conflict). The
// web app signs in at Keycloak, plays a video of main in a frame, shows a branch (its check, its
// code diff, its video beside the video of main), publishes it, creates a repository, deletes a
// branch and deletes a repository. Only in Chromium: the other browsers play the same player in
// player-package.spec.ts.
//
// The ports are fixed: the realms put the app's URL in the audience of their tokens.

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const PLAYER = join(ROOT, "packages/aula-player/dist");
const REALMS = fileURLToPath(new URL("../keycloak", import.meta.url));
const KEYCLOAK_IMAGE =
  "quay.io/keycloak/keycloak:26.8.2@sha256:8671e6d0c04be1cbad611282a4f01180c548af08a2b028686b00245e90c24406";
const KEYCLOAK = "http://127.0.0.1:8080";
const ISSUER = `${KEYCLOAK}/realms/aula`;
/** The app and the media origin: one `wrangler dev`, two host names. */
const PORT = 8787;
const APP = `http://localhost:${String(PORT)}`;
const MEDIA = `http://127.0.0.1:${String(PORT)}`;
const SECRET = "the upload secret of the test";
/** The largest upload of the test, so that the test of the limit sends little. */
const MAX_UPLOAD = 32_000_000;
/** The hosted files that the sites of the test carry: the voice of two-columns, not the large
 * files of other voices. */
const HOSTED_LIMIT = 25 * 1024 * 1024;

/** A child process whose output says when it is ready, until its disposal stops it. */
async function started(command: string, args: string[], options: SpawnOptions, readyLine: string, stop: () => void) {
  const child = spawn(command, args, { ...options, detached: true });
  let output = "";
  // Empty when the child is ready, else why it stopped.
  const stopped = await new Promise<string>((resolve) => {
    const read = (chunk: Buffer) => {
      output += chunk.toString();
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
      if (child.exitCode != null || child.pid == null) return;
      const exit = once(child, "exit");
      stop();
      if (child.exitCode == null) process.kill(-child.pid, "SIGTERM");
      await exit;
    },
  };
}

/** Keycloak in Docker, in dev mode, with the realms of ../keycloak/. */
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
  return started("docker", [...args, KEYCLOAK_IMAGE, "start-dev", "--import-realm"], {}, "Listening on:", () =>
    execFileSync("docker", ["rm", "-f", name], { stdio: "ignore" }),
  );
}

/** `npm run dev` in `folder` on the test's port. Its output goes to wrangler-dev.log of the
 * test's results (with the logs of the Worker and of the builds). */
async function wranglerDev(folder: string) {
  const dev = await started(
    "npm",
    ["run", "dev", "--", "--port", String(PORT), "--ip", "127.0.0.1"],
    { cwd: folder, env: { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "true" } },
    "Ready on",
    () => undefined,
  );
  return {
    [Symbol.asyncDispose]: async () => {
      await dev[Symbol.asyncDispose]();
      await writeFile(test.info().outputPath("wrangler-dev.log"), dev.log());
    },
  };
}

/** Runs `command` in `cwd`, with its output in the test's. */
const run = (command: string, args: string[], cwd: string) =>
  execFileSync(command, args, { cwd, stdio: "inherit", timeout: 180_000 });

/** The files of the root in git, in the work tree of a clone. */
const COLUMNS = "two-columns/index.ts";
const SHORT = "two-columns-short/index.ts";
const CHAPTER = "two-columns/a-bank-in-two-columns.ts";

/** A root of two videos of the fixtures, with the example kit and the packed aula and CLI (in
 * `packed`) in vendor/, and its package-lock.json: what Claude pushes. Gives its folder. */
async function testRoot(packed: string): Promise<string> {
  const root = join(packed, "root");
  await mkdir(join(root, "vendor"), { recursive: true });
  for (const name of ["aula", "aula-cli"]) await cp(join(packed, `${name}.tgz`), join(root, `vendor/${name}.tgz`));
  for (const video of ["two-columns", "two-columns-short"]) {
    await cp(join(ROOT, "fixtures", video), join(root, video), { recursive: true });
  }
  const kit = join(ROOT, "examples/example-kit");
  for (const file of await readdir(kit)) {
    if (file.endsWith(".ts")) await cp(join(kit, file), join(root, "example-kit", file));
  }
  await writeFile(
    join(root, "example-kit/package.json"),
    JSON.stringify({ name: "example-kit", private: true, type: "module", exports: { ".": "./index.ts" } }),
  );
  await writeFile(
    join(root, "aula.json"),
    '{\n  "entry": "./index.ts",\n  "theme": "./theme.ts",\n  "language": "en"\n}\n',
  );
  await writeFile(join(root, "theme.ts"), "const theme = {};\nexport default theme;\n");
  await writeFile(
    join(root, "index.ts"),
    [
      'import { AulaSeries } from "@beff/aula";',
      'import twoColumns from "./two-columns/index.ts";',
      'import twoColumnsShort from "./two-columns-short/index.ts";',
      "",
      'export default AulaSeries({ id: "finance", title: "Finance", description: "Two videos.", videos: [twoColumns, twoColumnsShort] });',
      "",
    ].join("\n"),
  );
  const manifest = {
    name: "finance",
    private: true,
    type: "module",
    dependencies: {
      "@beff/aula": "file:vendor/aula.tgz",
      "@beff/aula-cli": "file:vendor/aula-cli.tgz",
      "example-kit": "file:example-kit",
    },
  };
  await writeFile(join(root, "package.json"), JSON.stringify(manifest, null, 2) + "\n");
  await writeFile(join(root, ".gitignore"), "node_modules/\n");
  run("npm", ["install", "--package-lock-only", "--no-audit", "--no-fund"], root);
  return root;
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
    console.log(method + " " + url + " " + (await http(method, url, hash)));
  }
  for (const [host, port] of [["1.1.1.1", 80], ["github.com", 22]]) {
    console.log("TCP " + host + ":" + String(port) + " " + (await tcp(host, port)));
  }
  process.exit(1);
})();
`;

/** An access token of Keycloak for the user of the realm, by the client `client`. */
async function token(realm: string, client: string): Promise<string> {
  const answer = await fetch(`${KEYCLOAK}/realms/${realm}/protocol/openid-connect/token`, {
    method: "POST",
    body: new URLSearchParams({ grant_type: "password", client_id: client, username: "alice", password: "alice" }),
  });
  expect(answer.status).toBe(200);
  return String(Reflect.get(Object(await answer.json()), "access_token"));
}

/** A call of the MCP server, with the token `bearer`. */
const mcp = (bearer: string | null | undefined, method: string, params: object) =>
  fetch(`${APP}/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      ...(bearer == null ? {} : { Authorization: `Bearer ${bearer}` }),
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });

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

/** The git URL that the tool `remote` gives for `root`. */
async function remoteUrl(bearer: string, root: string): Promise<string> {
  const { text, refused } = await tool(bearer, "remote", { root });
  expect(refused, text).toBe(false);
  const url = /http:\/\/x:[^@\s]+@localhost:\d+\/git\/[^\s]+\.git/.exec(text)?.[0];
  if (url == null) throw new Error(`the tool remote gave no git URL: ${text}`);
  return url;
}

/** `git` in `cwd`, with no config of this machine: its exit code and its output. */
function git(cwd: string, ...args: string[]): { status: number | null | undefined; output: string } {
  const env = {
    ...process.env,
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_TERMINAL_PROMPT: "0",
    GIT_AUTHOR_NAME: "Alice",
    GIT_AUTHOR_EMAIL: "alice@example.com",
    GIT_COMMITTER_NAME: "Alice",
    GIT_COMMITTER_EMAIL: "alice@example.com",
  };
  const done = spawnSync("git", args, { cwd, env, encoding: "utf8", timeout: 60_000 });
  return { status: done.status, output: done.stdout + done.stderr };
}

/** `git` that must succeed: its standard output, trimmed. */
function gitOk(cwd: string, ...args: string[]): string {
  const { status, output } = git(cwd, ...args);
  expect(status, `git ${args.join(" ")}\n${output}`).toBe(0);
  return output.trim();
}

/** The upload URL that the tool `upload` gives. */
async function uploadUrl(bearer: string): Promise<string> {
  const answer = await mcp(bearer, "tools/call", { name: "upload", arguments: {} });
  expect(answer.status).toBe(200);
  const url = new RegExp(`${APP}/upload/[^\\s"\\\\]+`).exec(await answer.text())?.[0];
  if (url == null) throw new Error("the tool upload gave no upload URL");
  return url;
}

/** The answer to the upload of `body` at `url`. */
async function upload(url: string, body: BodyInit): Promise<{ status: number; text: string }> {
  // `duplex` lets a stream be the body; Node's types do not have it.
  const init: RequestInit & { duplex: "half" } = { method: "POST", body, duplex: "half" };
  const answer = await fetch(url, init);
  return { status: answer.status, text: await answer.text() };
}

/** The bytes of a tar of `folder`. */
const tar = (folder: string): Uint8Array<ArrayBuffer> =>
  new Uint8Array(execFileSync("tar", ["-C", folder, "-c", "."], { maxBuffer: 256 * 1024 * 1024 }));

test("aula-cloud: an upload gives a link that plays, and git keeps a root, with Keycloak's tokens", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "one browser runs Wrangler");
  test.setTimeout(540_000);
  await using temp = await mkdtempDisposable(join(tmpdir(), "aula-cloud-e2e-"));
  // Keycloak starts while the packages are packed and installed. It stops at the end, also when
  // the setup fails.
  const issuer = keycloak();
  await using stopIssuer = { [Symbol.asyncDispose]: async () => (await issuer)[Symbol.asyncDispose]() };

  // The packages at this checkout's version, packed: aula and its CLI for the root in git (its
  // build makes the player too), the player and aula-cloud for the app.
  run("pnpm", ["--filter", "@beff/aula", "--filter", "@beff/aula-cli", "build"], ROOT);
  for (const name of ["aula", "aula-cli", "aula-player"]) {
    run("pnpm", ["--dir", `packages/${name}`, "pack", "--out", join(temp.path, `${name}.tgz`)], ROOT);
  }
  const source = await testRoot(temp.path);
  run("pnpm", ["--filter", "@beff/aula-cloud", "build"], ROOT);
  run("pnpm", ["--dir", "packages/aula-cloud", "pack", "--out", join(temp.path, "aula-cloud.tgz")], ROOT);
  run("tar", ["-xzf", "aula-cloud.tgz"], temp.path);
  const app = join(temp.path, "videos-app");
  run("node", ["package/dist/cli.js", "init", app, "--language", "en"], temp.path);

  // The player line of package.json names the packed player.
  const manifest: unknown = JSON.parse(await readFile(join(PLAYER, "aula-player.json"), "utf8"));
  const version = String(Reflect.get(Object(manifest), "aula"));
  const project: unknown = JSON.parse(await readFile(join(app, "package.json"), "utf8"));
  const dependencies: Record<string, string> = Reflect.get(Object(project), "dependencies");
  expect(dependencies[`aula-player-${version}`]).toBe(`npm:@beff/aula-player@${version}`);
  dependencies[`aula-player-${version}`] = `file:${join(temp.path, "aula-player.tgz")}`;
  await writeFile(join(app, "package.json"), JSON.stringify(project, null, 2));
  run("npm", ["install", "--no-audit", "--no-fund"], app);
  await writeFile(
    join(app, ".dev.vars"),
    [
      `APP_URL=${APP}`,
      `MEDIA_URL=${MEDIA}`,
      `OIDC_ISSUER=${ISSUER}`,
      "OIDC_CLIENT_ID=aula-cloud",
      `UPLOAD_SECRET=${SECRET}`,
      `MAX_UPLOAD_BYTES=${String(MAX_UPLOAD)}`,
      "",
    ].join("\n"),
  );

  // The hosted files of English in the R2 of `wrangler dev`, from the site of the fixtures: the
  // copy step of `npm run dev` (copy-hosted.js) finds them there, and downloads nothing.
  const hostedFiles: unknown = Reflect.get(Object(Reflect.get(Object(manifest), "hosted")), "en");
  if (!Array.isArray(hostedFiles) || hostedFiles.length === 0) throw new Error("the player lists no hosted file of en");
  for (const file of hostedFiles) {
    const key = `${String(Reflect.get(Object(file), "sha256"))}/${String(Reflect.get(Object(file), "name"))}`;
    const from = join(FIXTURES_SITE, "aula-assets", key);
    run("npx", ["wrangler", "r2", "object", "put", `aula-cloud-bundles/hosted/${key}`, "--file", from, "--local"], app);
  }

  const hostedUrl = String(Reflect.get(Object(hostedFiles[0]), "url"));
  const hostedSha256 = String(Reflect.get(Object(hostedFiles[0]), "sha256"));

  // The sites to upload: the list and the root page of the site of the fixtures, one video, and
  // the hosted files of its voice (the site has them: `--copy-assets`).
  const list = (await readdir(FIXTURES_SITE)).find((file) => /^site-[0-9a-f]+\.json$/.test(file));
  if (list == null) throw new Error(`the site in ${FIXTURES_SITE} has no site list`);
  const hosted: string[] = [];
  for (const file of await readdir(join(FIXTURES_SITE, "aula-assets"), { recursive: true })) {
    const info = await stat(join(FIXTURES_SITE, "aula-assets", file));
    if (info.isFile() && info.size <= HOSTED_LIMIT) hosted.push(join("aula-assets", file));
  }
  const site = async (name: string, video: string) => {
    const folder = join(temp.path, name);
    for (const file of [list, "index.html", video, ...hosted]) {
      await cp(join(FIXTURES_SITE, file), join(folder, file), { recursive: true });
    }
    return folder;
  };
  /** The site of two-columns with its manifest changed by `change`, as a tar. */
  const edited = async (name: string, change: (manifest: string) => Promise<void>) => {
    const folder = await site(name, "two-columns");
    await change(join(folder, "two-columns/aula-bundle.json"));
    return tar(folder);
  };
  const first = await site("first", "two-columns");
  const second = await site("second", "two-columns-short");

  const keycloakServer = await issuer;
  // Keycloak's own start time, for the log of CI.
  console.log(/Keycloak .* started in [\d.]+s/.exec(keycloakServer.output)?.[0]);
  await using dev = await wranglerDev(app);

  await test.step("the app serves the players, isolated", async () => {
    const player = await fetch(`${APP}/players/${version}/`);
    expect(player.status).toBe(200);
    expect(await player.text()).toContain("{{aula:data}}");
    expect(player.headers.get("cross-origin-opener-policy")).toBe("same-origin");
    expect(player.headers.get("cross-origin-embedder-policy")).toBe("require-corp");
  });

  await test.step("the discovery names Keycloak", async () => {
    for (const path of ["/.well-known/oauth-protected-resource", "/.well-known/oauth-protected-resource/mcp"]) {
      const answer = await fetch(`${APP}${path}`);
      expect(answer.status).toBe(200);
      expect(await answer.json()).toMatchObject({ resource: APP, authorization_servers: [ISSUER] });
    }
  });

  await test.step("the MCP server refuses each tool with no token", async () => {
    const calls: [string, object][] = [
      ["upload", {}],
      ["list", {}],
      ["remote", { root: "finance" }],
      ["publish", { root: "finance", commit: "0".repeat(40) }],
    ];
    for (const [name, args] of calls) {
      expect((await mcp(null, "tools/call", { name, arguments: args })).status, name).toBe(401);
    }
  });

  await test.step("the MCP server refuses a call with no token or a wrong token", async () => {
    const expiring = await token("aula", "claude-short");
    const wrong = {
      none: null,
      "not a token": "abc",
      "wrong audience": await token("aula", "other-app"),
      "wrong issuer": await token("elsewhere", "claude"),
    };
    for (const [what, bearer] of Object.entries(wrong)) {
      const answer = await mcp(bearer, "tools/call", { name: "upload", arguments: {} });
      expect(answer.status, what).toBe(401);
      expect(answer.headers.get("www-authenticate"), what).toContain(
        `resource_metadata="${APP}/.well-known/oauth-protected-resource"`,
      );
    }
    // The token of claude-short lasts 1 s.
    await sleep(2500);
    expect((await mcp(expiring, "tools/call", { name: "upload", arguments: {} })).status).toBe(401);
  });

  const bearer = await token("aula", "claude");
  const links: string[] = [];

  await test.step("upload, with a token of Keycloak, gives an upload URL that works one time", async () => {
    const tools = await mcp(bearer, "tools/list", {});
    expect(tools.status).toBe(200);
    expect(await tools.text()).toContain('"name":"upload"');
    const url = await uploadUrl(bearer);
    // The command of the tool's answer.
    const link = execFileSync(
      "sh",
      [
        "-c",
        'tar -C "$1" -c --exclude=./assets . | curl --silent --show-error --fail-with-body --data-binary @- "$2"',
        "sh",
        first,
        url,
      ],
      { encoding: "utf8" },
    ).trim();
    expect(link).toMatch(new RegExp(`^${APP}/v/[a-z2-7]+/$`));
    links.push(link);
    const again = await upload(url, tar(first));
    expect(again.status).toBe(401);
    expect(again.text).toContain("was used");
  });

  await test.step("an upload URL that expired or was changed is refused", async () => {
    const url = await uploadUrl(bearer);
    const [payload = "", signature = ""] = url.slice(`${APP}/upload/`.length).split(".");
    const claims: unknown = JSON.parse(Buffer.from(payload, "base64url").toString());
    const changed = Buffer.from(JSON.stringify({ ...Object(claims), exp: 4_000_000_000 })).toString("base64url");
    const tampered = await upload(`${APP}/upload/${changed}.${signature}`, tar(first));
    expect(tampered.status).toBe(401);
    expect(tampered.text).toContain("not an upload URL");
    const old = Buffer.from(JSON.stringify({ id: "expiredlinkx", exp: 1 })).toString("base64url");
    const signed = createHmac("sha256", SECRET).update(old).digest("base64url");
    const expired = await upload(`${APP}/upload/${old}.${signed}`, tar(first));
    expect(expired.status).toBe(401);
    expect(expired.text).toContain("expired");
  });

  await test.step("the app refuses an upload that is not a site of aula with a player here", async () => {
    const bundle = await readFile(join(first, "two-columns/aula-bundle.json"), "utf8");
    const old = bundle.replace(`"aula":"${version}"`, `"aula":"0.0.1"`);
    expect(old).not.toBe(bundle);
    // The upload over the limit: a site with a large file, sent in chunks with no length, so the
    // app counts its bytes.
    const large = await site("large", "two-columns");
    await writeFile(join(large, "large.bin"), new Uint8Array(MAX_UPLOAD));
    const largeTar = tar(large);
    const tooLarge = new ReadableStream<Uint8Array>({
      start(controller) {
        for (let at = 0; at < largeTar.length; at += 1_000_000)
          controller.enqueue(largeTar.subarray(at, at + 1_000_000));
        controller.close();
      },
    });
    const refused: [BodyInit, number, string][] = [
      [await edited("no-manifest", (file) => rm(file)), 400, "no aula-bundle.json"],
      [await edited("bad-manifest", (file) => writeFile(file, '{"format":1}')), 400, "is not the manifest"],
      [await edited("no-player", (file) => writeFile(file, old)), 400, "no player for aula 0.0.1"],
      [tooLarge, 413, "larger than 32 MB"],
    ];
    for (const [body, status, message] of refused) {
      const answer = await upload(await uploadUrl(bearer), body);
      expect(answer.text).toContain(message);
      expect(answer.status).toBe(status);
    }
  });

  await test.step("a second upload gives another link, and each link keeps its video", async () => {
    const answer = await upload(await uploadUrl(bearer), tar(second));
    expect(answer.status).toBe(201);
    links.push(answer.text.trim());
    expect(new Set(links).size).toBe(2);
    for (const [link, video] of [
      [links[0] ?? "", "two-columns"],
      [links[1] ?? "", "two-columns-short"],
    ] as const) {
      const moved = await fetch(link, { redirect: "manual" });
      expect(moved.status).toBe(302);
      const id = link.slice(`${APP}/v/`.length, -1);
      expect(moved.headers.get("location")).toBe(`${MEDIA}/s/${id}/${video}/`);
      const bundle = await fetch(`${MEDIA}/s/${id}/${video}/aula-bundle.json`);
      expect(await bundle.json()).toMatchObject({ id: video });
    }
    expect((await fetch(`${APP}/v/nosuchlinkxx/`)).status).toBe(404);
  });

  await test.step("the first link plays, with no token, from the media origin", async () => {
    const asked: string[] = [];
    page.on("request", (request) => asked.push(request.url()));
    const answer = await page.goto(links[0] ?? "");
    const id = (links[0] ?? "").slice(`${APP}/v/`.length, -1);
    expect(page.url()).toBe(`${MEDIA}/s/${id}/two-columns/`);
    expect(answer?.headers()["cross-origin-opener-policy"]).toBe("same-origin");
    expect(answer?.headers()["cross-origin-embedder-policy"]).toBe("require-corp");
    await plays(page);
    const bundle = asked.filter((url) => url.includes("aula-bundle.json") || url.includes("/code/"));
    expect(bundle.length).toBeGreaterThan(0);
    for (const url of bundle) expect(url.startsWith(`${MEDIA}/s/${id}/two-columns/`), url).toBe(true);
    expect(asked.filter((url) => url.startsWith(APP))).toEqual([links[0]]);
  });

  // The source in git: the root "finance", cloned and pushed with real git through the Worker.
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
  /** The line of `list` of a branch: its commit, then its links, its errors or `building`. */
  const listed = async (name: string): Promise<string> => {
    const { text } = await tool(bearer, "list", {});
    const lines = text.split("\n");
    const at = lines.findIndex((line) => line.startsWith(`  ${name} @`));
    if (at === -1) return "";
    const rest = lines.slice(at + 1);
    const end = rest.findIndex((line) => !line.startsWith("    "));
    return [lines[at], ...rest.slice(0, end === -1 ? rest.length : end)].join("\n");
  };
  const preview = (name: string, video: string) => `${APP}/r/finance/@${commits[name] ?? ""}/${video}/`;
  const published = (video: string) => `${APP}/r/finance/${video}/`;

  await test.step("remote makes a root; a branch push goes through, also one over 1 MiB", async () => {
    expect((await tool(bearer, "list", {})).text).toContain("no root yet");
    expect((await tool(bearer, "remote", { root: "../finance" })).refused).toBe(true);
    const url = await remoteUrl(bearer, "finance");
    gitOk(temp.path, "clone", url, work);
    // The root with the packed packages of aula in vendor/ (about 32 MB): over 1 MiB, git sends a
    // probe request first (its body is only a flush, 0000).
    await cp(source, work, { recursive: true });
    gitOk(work, "switch", "-c", "maria/two-columns");
    gitOk(work, "add", ".");
    gitOk(work, "commit", "-m", "two columns");
    gitOk(work, "push", "origin", "maria/two-columns");
    commits["maria/two-columns"] = gitOk(work, "rev-parse", "HEAD");
    expect(await listed("maria/two-columns")).toMatch(/^ {2}maria\/two-columns @[0-9a-f]{40}: /);
  });

  await test.step("a second remote clones the branch back", async () => {
    const back = join(temp.path, "finance-back");
    gitOk(temp.path, "clone", "--branch", "maria/two-columns", await remoteUrl(bearer, "finance"), back);
    expect(gitOk(back, "rev-parse", "HEAD")).toBe(commits["maria/two-columns"]);
    expect(await readFile(join(back, "vendor/aula-cli.tgz"))).toEqual(
      await readFile(join(work, "vendor/aula-cli.tgz")),
    );
  });

  // The other branches start from the first commit: their builds run at the same time.
  const base = commits["maria/two-columns"] ?? "";
  await test.step("each push is built: list gives its links, or its errors", async () => {
    await branch("bob/columns", base, () => edit(COLUMNS, "say`Two Columns`", "say`Two Columns by Bob`"));
    await branch("carol/columns", base, () => edit(COLUMNS, "say`Two Columns`", "say`Two Columns by Carol`"));
    await branch("alice/short", base, () => edit(SHORT, "say`Two Columns Short`", "say`Two Columns Short by Alice`"));
    await branch("broken", base, () =>
      edit(CHAPTER, "export default AulaChapter(", 'throw new Error("a broken chapter");\nexport default AulaChapter('),
    );
    await branch("portuguese", base, () => edit("aula.json", '"language": "en"', '"language": "pt-BR"'));
    // Code of the root: npm ci runs the preinstall script of the root's package.json.
    await branch("egress", base, async () => {
      await writeFile(join(work, "probe.cjs"), probe(hostedUrl));
      await edit(
        "package.json",
        '"private": true,',
        '"private": true,\n  "scripts": { "preinstall": "node probe.cjs" },',
      );
    });
    const names = Object.keys(commits);
    await expect
      .poll(async () => (await Promise.all(names.map(listed))).filter((line) => line.endsWith(": building")), {
        timeout: 300_000,
        intervals: [2000],
      })
      .toEqual([]);
    for (const name of ["maria/two-columns", "bob/columns", "carol/columns", "alice/short"]) {
      expect(await listed(name)).toBe(
        `  ${name} @${commits[name] ?? ""}: ${preview(name, "two-columns")} ${preview(name, "two-columns-short")}`,
      );
    }
    const broken = await listed("broken");
    expect(broken).toContain("the build failed");
    expect(broken).toContain("aula check failed");
    expect(broken).toContain("a broken chapter");
    expect(broken).not.toContain(APP);
    expect((await fetch(preview("broken", "two-columns"), { redirect: "manual" })).status).toBe(404);
    expect(await listed("portuguese")).toContain(
      "the root is in pt-BR: this app builds roots in en (LANGUAGE of wrangler.jsonc), and R2 has only their hosted files",
    );
  });

  await test.step("code in the Container reaches only npm's registry and the hosted files of R2", async () => {
    const egress = await listed("egress");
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

  await test.step("the preview link of a commit plays", async () => {
    const target = await fetch(preview("maria/two-columns", "two-columns"), { redirect: "manual" });
    expect(target.status).toBe(302);
    expect(target.headers.get("location")).toMatch(new RegExp(`^${MEDIA}/s/[a-z2-7]+/two-columns/$`));
    await page.goto(preview("maria/two-columns", "two-columns"));
    await plays(page);
  });

  await test.step("publish refuses a commit that failed its build, and makes main", async () => {
    expect((await tool(bearer, "publish", { root: "finance", commit: "c3d4" })).refused).toBe(true);
    expect((await tool(bearer, "publish", { root: "nosuchroot", commit: base })).refused).toBe(true);
    const broken = await tool(bearer, "publish", { root: "finance", commit: commits["broken"] ?? "" });
    expect(broken.refused).toBe(true);
    expect(broken.text).toContain("failed its build");
    expect(main()).toBe("");
    expect((await fetch(published("two-columns"), { redirect: "manual" })).status).toBe(404);
    const madeMain = await tool(bearer, "publish", { root: "finance", commit: base });
    expect(madeMain).toEqual({
      text: [`main of finance is ${base}`, published("two-columns"), published("two-columns-short")].join("\n"),
      refused: false,
    });
    expect(main()).toBe(base);
  });

  await test.step("the web app signs in at Keycloak, and plays a video of main at its published link", async () => {
    await page.goto(`${APP}/`);
    // The app sends the browser to the issuer: Keycloak's sign-in page.
    expect(page.url()).toContain(`${ISSUER}/protocol/openid-connect/auth`);
    await page.locator("#username").fill("alice");
    await page.locator("#password").fill("alice");
    await page.locator("#kc-login").click();
    await page.waitForURL(`${APP}/`);
    await page.getByRole("link", { name: "finance" }).click();
    await page.waitForURL(`${APP}/repositories/finance`);
    await expect(page.getByText(base.slice(0, 7))).toBeVisible();
    // The Kumo block shows the files of main.
    await expect(page.getByText("aula.json").first()).toBeVisible();
    const frame = page.locator('iframe[title="two-columns on main"]');
    await expect(frame).toHaveAttribute("src", published("two-columns"));
    await plays(page.frameLocator('iframe[title="two-columns on main"]'));
    // The reads of the git views need the session.
    expect((await fetch(`${APP}/api/artifacts/namespaces/default/repos`)).status).toBe(401);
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

  /** The title of a published video, from its bundle. */
  const title = async (video: string) => {
    const moved = await fetch(published(video), { redirect: "manual" });
    const bundle = await fetch(`${moved.headers.get("location") ?? ""}aula-bundle.json`);
    return String(Reflect.get(Object(await bundle.json()), "title"));
  };

  await test.step("a branch shows its check, its code diff, and its video beside the video of main", async () => {
    const bob = commits["bob/columns"] ?? "";
    await page.goto(`${APP}/repositories/finance/branches`);
    const row = page.getByRole("row").filter({ hasText: "bob/columns" });
    await expect(row).toContainText("Alice");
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
    await plays(page.frameLocator('iframe[title="two-columns on bob/columns"]'));
  });

  await test.step("Publish in the web app moves main to the branch", async () => {
    const bob = commits["bob/columns"] ?? "";
    await page.getByRole("button", { name: "Publish" }).click();
    await page.waitForURL(`${APP}/repositories/finance`);
    expect(main()).toBe(bob);
    await expect(page.getByText(bob.slice(0, 7))).toBeVisible();
    expect(await title("two-columns")).toBe("Two Columns by Bob");
  });

  await test.step("two branches that changed different videos both publish: the second merges", async () => {
    const bob = commits["bob/columns"] ?? "";
    const alice = commits["alice/short"] ?? "";
    expect((await tool(bearer, "publish", { root: "finance", commit: bob })).text).toBe(
      [`main of finance is ${bob}`, published("two-columns"), published("two-columns-short")].join("\n"),
    );
    const merged = await tool(bearer, "publish", { root: "finance", commit: alice });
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
    expect(await listed("main")).toBe(
      `  main @${merge}: ${published("two-columns")} ${published("two-columns-short")}`,
    );
  });

  await test.step("two branches that changed the same line conflict", async () => {
    const merge = main();
    const carol = await tool(bearer, "publish", { root: "finance", commit: commits["carol/columns"] ?? "" });
    expect(carol.refused).toBe(true);
    expect(carol.text).toContain(`conflicts with main (${merge}) in ${COLUMNS}`);
    expect(main()).toBe(merge);
  });

  await test.step("the web app creates a repository, deletes a branch and deletes a repository", async () => {
    await page.goto(`${APP}/`);
    await page.getByLabel("New repository").fill("onboarding");
    await page.getByRole("button", { name: "Create" }).click();
    await page.waitForURL(`${APP}/repositories/onboarding`);
    await expect(page.getByText("main has no commit yet")).toBeVisible();
    expect((await tool(bearer, "list", {})).text).toContain("onboarding: no branch");

    await page.goto(`${APP}/repositories/finance/branches`);
    await page.getByRole("button", { name: "Delete broken" }).click();
    await expect(page.getByRole("link", { name: "broken" })).toBeHidden();
    expect(gitOk(work, "ls-remote", "origin", "refs/heads/broken")).toBe("");
    expect(gitOk(work, "ls-remote", "origin", "refs/heads/egress")).not.toBe("");

    await page.goto(`${APP}/`);
    await page.getByRole("button", { name: "Delete onboarding" }).click();
    await expect(page.getByRole("link", { name: "onboarding" })).toBeHidden();
    expect((await tool(bearer, "list", {})).text).not.toContain("onboarding");
  });
});
