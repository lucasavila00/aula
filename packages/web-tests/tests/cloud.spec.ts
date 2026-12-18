import { execFileSync, spawn, type SpawnOptions } from "node:child_process";
import { createHmac } from "node:crypto";
import { once } from "node:events";
import { cp, mkdtempDisposable, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import { expect, test } from "@playwright/test";

import { plays } from "../host-page.ts";
import { FIXTURES_SITE } from "../sites.ts";

// aula-cloud end to end, as a company runs it: `aula-cloud init` from the packed @beff/aula-cloud,
// the player line of its package.json changed to the packed @beff/aula-player of this checkout
// (no player of this version is on npm), `npm install`, and `npm run dev` (Wrangler, on this
// machine). The tokens come from a real Keycloak (Docker, the realms of ../keycloak/). Through the
// MCP tool `upload` the test sends sites of `aula site` (the site of the fixtures, with one video
// each), checks each refusal, and Playwright plays a link. Only in Chromium: the other browsers
// play the same player in player-package.spec.ts.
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

/** `npm run dev` in `folder` on the test's port. */
const wranglerDev = (folder: string) =>
  started(
    "npm",
    ["run", "dev", "--", "--port", String(PORT), "--ip", "127.0.0.1"],
    { cwd: folder, env: { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "true" } },
    "Ready on",
    () => undefined,
  );

/** Runs `command` in `cwd`, with its output in the test's. */
const run = (command: string, args: string[], cwd: string) =>
  execFileSync(command, args, { cwd, stdio: "inherit", timeout: 180_000 });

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

test("aula-cloud: an upload through the MCP tool gives a link that plays, with Keycloak's tokens", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "one browser runs Wrangler");
  test.setTimeout(420_000);
  await using temp = await mkdtempDisposable(join(tmpdir(), "aula-cloud-e2e-"));
  // Keycloak starts while the packages are packed and installed.
  const issuer = keycloak();

  // The two packages at this checkout's version, packed.
  run("pnpm", ["--dir", "packages/aula-player", "pack", "--out", join(temp.path, "aula-player.tgz")], ROOT);
  run("pnpm", ["--filter", "@beff/aula-cloud", "build"], ROOT);
  run("pnpm", ["--dir", "packages/aula-cloud", "pack", "--out", join(temp.path, "aula-cloud.tgz")], ROOT);
  run("tar", ["-xzf", "aula-cloud.tgz"], temp.path);
  const app = join(temp.path, "videos-app");
  run("node", ["package/dist/cli.js", "init", app], temp.path);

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
      `UPLOAD_SECRET=${SECRET}`,
      `MAX_UPLOAD_BYTES=${String(MAX_UPLOAD)}`,
      "",
    ].join("\n"),
  );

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

  await using keycloakServer = await issuer;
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
});
