import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { cp, mkdir, mkdtempDisposable, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

import { expect, test } from "@playwright/test";

import { hostPage, plays } from "../host-page.ts";
import { FIXTURES_SITE } from "../sites.ts";

// aula-cloud end to end, as a company runs it: `aula-cloud init` from the packed @beff/aula-cloud,
// the player line of its package.json changed to the packed @beff/aula-player of this checkout
// (no player of this version is on npm), `npm install`, and `npm run dev` (Wrangler, on this
// machine). The test adds the bundle of two-columns, a list and a page filled with `player-page`
// to the static files, and the video plays through Wrangler. Only in Chromium: the other browsers
// play the same player in player-package.spec.ts.

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const PLAYER = join(ROOT, "packages/aula-player/dist");
/** The largest file that Wrangler serves as a static asset. */
const ASSET_LIMIT = 25 * 1024 * 1024;

/** A free port of this machine. */
async function freePort(): Promise<number> {
  const server = createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  server.close();
  await once(server, "close");
  if (address == null || typeof address === "string") throw new Error("no free port");
  return address.port;
}

/** `npm run dev` in `folder` on `port`, until its disposal stops it and its children. */
async function wranglerDev(folder: string, port: number) {
  const child = spawn("npm", ["run", "dev", "--", "--port", String(port), "--ip", "127.0.0.1"], {
    cwd: folder,
    detached: true,
    env: { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "true" },
  });
  let output = "";
  const ready = new Promise<void>((resolve, reject) => {
    const read = (chunk: Buffer) => {
      output += chunk.toString();
      if (output.includes("Ready on")) resolve();
    };
    child.stdout.on("data", read);
    child.stderr.on("data", read);
    child.on("exit", (code) => reject(new Error(`npm run dev stopped (${String(code)}):\n${output}`)));
  });
  await ready;
  return {
    [Symbol.asyncDispose]: async () => {
      if (child.exitCode != null || child.pid == null) return;
      const exit = once(child, "exit");
      process.kill(-child.pid, "SIGTERM");
      await exit;
    },
  };
}

/** Runs `command` in `cwd`, with its output in the test's. */
const run = (command: string, args: string[], cwd: string) =>
  execFileSync(command, args, { cwd, stdio: "inherit", timeout: 180_000 });

test("aula-cloud: npm run dev serves the packed player, and a video plays through Wrangler", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "one browser runs Wrangler");
  test.setTimeout(300_000);
  await using temp = await mkdtempDisposable(join(tmpdir(), "aula-cloud-e2e-"));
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

  // The static files of the host: the bundle, the hosted files that Wrangler serves, the list
  // and the page of the video in the folder of the player.
  const base = `/players/${version}/`;
  const { list, html } = await hostPage(PLAYER, {
    base,
    list: "/v/site.json",
    bundles: { "two-columns": "/b/k3j9/" },
    hosted: "/aula-assets/",
  });
  const files = join(app, "public");
  await cp(join(FIXTURES_SITE, "two-columns"), join(files, "b/k3j9"), { recursive: true });
  const hosted = join(FIXTURES_SITE, "aula-assets");
  for (const file of await readdir(hosted, { recursive: true })) {
    const info = await stat(join(hosted, file));
    if (info.isFile() && info.size <= ASSET_LIMIT) {
      await cp(join(hosted, file), join(files, "aula-assets", file));
    }
  }
  await mkdir(join(files, "v"), { recursive: true });
  await writeFile(join(files, "v/site.json"), JSON.stringify(list));
  await mkdir(join(files, `players/${version}/two-columns`), { recursive: true });
  await writeFile(join(files, `players/${version}/two-columns/index.html`), html);

  const port = await freePort();
  await using dev = await wranglerDev(app, port);
  const origin = `http://127.0.0.1:${String(port)}`;
  const player = await page.request.get(`${origin}${base}`);
  expect(player.status()).toBe(200);
  expect(await player.text()).toContain("{{aula:data}}");
  expect(player.headers()["cross-origin-opener-policy"]).toBe("same-origin");
  expect(player.headers()["cross-origin-embedder-policy"]).toBe("require-corp");
  await page.goto(`${origin}${base}two-columns/`);
  await plays(page);
});
