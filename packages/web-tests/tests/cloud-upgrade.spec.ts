import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { appendFile, cp, mkdir, mkdtempDisposable, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";

import { expect } from "@playwright/test";

import {
  aulaCloudDev,
  fixtureSite,
  install,
  MEDIA,
  playerVersion,
  putHosted,
  r2Has,
  run,
  SECRET,
  setEnv,
  signIn,
  tar,
  test,
  upload,
  uploadUrl,
  wrangler,
} from "../cloud-setup.ts";
import { plays } from "../host-page.ts";

// An upgrade of aula-cloud, as a company does it (../cloud-setup.ts): `aula-cloud init` at the
// packed version N of this checkout, `aula-cloud dev`, an upload of two-columns, stop. Then the
// same checkout packed as version N+1, with one more D1 migration, one more Durable Object and a
// player of N+1, goes in with `npm install`. `deploy --dry-run` prints the plan and writes nothing
// to the state; `dev` again plays the link of version N and keeps its data. A setting that .env
// does not have stops `dev` and `deploy --dry-run` before they write anything. Only in Chromium,
// in the `cloud-upgrade` group, with its own packed packages and Keycloak (../cloud-setup.ts).

/** The output of `npx aula-cloud <args>` in `app`: its exit code, and its output. */
function aulaCloud(app: string, ...args: string[]): { status: number | null | undefined; output: string } {
  const done = spawnSync("npx", ["aula-cloud", ...args], {
    cwd: app,
    env: { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "true" },
    encoding: "utf8",
    timeout: 180_000,
  });
  return { status: done.status, output: done.stdout + done.stderr };
}

/** A hash of each file of `folder` and its path: it changes when a file of it changes. */
async function folderHash(folder: string): Promise<string> {
  const hash = createHash("sha256");
  const files = (await readdir(folder, { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .toSorted();
  for (const file of files) hash.update(file).update(await readFile(file));
  return hash.digest("hex");
}

/** Changes the JSON file `file` with `change`. */
async function editJson(file: string, change: (json: Record<string, unknown>) => void): Promise<void> {
  const json: Record<string, unknown> = JSON.parse(await readFile(file, "utf8"));
  change(json);
  await writeFile(file, JSON.stringify(json, null, 2));
}

test("aula-cloud: an upgrade keeps the links and the data, and a missing setting stops before it writes", async ({
  browser,
  page,
  cloud,
}) => {
  test.setTimeout(420_000);
  cloud.registry.clear();
  await using temp = await mkdtempDisposable(join(tmpdir(), "aula-cloud-upgrade-"));
  const { packed } = cloud;
  const { version, manifest } = await playerVersion();
  const [major, minor, patch] = version.split(".").map(Number);
  const next = `${String(major)}.${String(minor)}.${String((patch ?? 0) + 1)}`;
  const migration = "CREATE TABLE upgrade_test (note TEXT NOT NULL);\n";
  const hosted = Reflect.get(Object(Reflect.get(Object(manifest), "hosted")), "en");
  if (!Array.isArray(hosted)) throw new Error("the player lists no hosted file of en");

  // Version N: the packed aula-cloud with one more D1 migration than the schema, so that it has
  // data in D1.
  const n = join(temp.path, "n");
  await mkdir(n);
  run("tar", ["-xzf", packed.cloud, "-C", n], temp.path);
  // The upgrade uploads sites and plays links; it starts no Container. No Containers in `dev`
  // stops Wrangler from building its Docker image and pulling the egress image on every start.
  const wranglerConfig = join(n, "package/template/wrangler.jsonc");
  const wranglerTemplate = await readFile(wranglerConfig, "utf8");
  const noContainers = wranglerTemplate.replace('  "assets":', '  "dev": { "enable_containers": false },\n  "assets":');
  expect(noContainers).not.toBe(wranglerTemplate);
  await writeFile(wranglerConfig, noContainers);
  await mkdir(join(n, "package/migrations"), { recursive: true });
  await writeFile(join(n, "package/migrations/0002_upgrade_test.sql"), migration);
  run("tar", ["-czf", join(temp.path, "cloud-n.tgz"), "package"], n);

  // Version N+1: one more D1 migration, one more Durable Object, and the player of N+1.
  const n1 = join(temp.path, "n1");
  await cp(n, n1, { recursive: true });
  await writeFile(
    join(n1, "package/migrations/0003_upgrade_test.sql"),
    "ALTER TABLE upgrade_test ADD COLUMN later TEXT;\n",
  );
  await editJson(join(n1, "package/package.json"), (json) => {
    json["version"] = next;
    delete Object(json["dependencies"])[`aula-player-${version}`];
    Object(json["dependencies"])[`aula-player-${next}`] = `npm:@beff/aula-player@${next}`;
  });
  const config = join(n1, "package/template/wrangler.jsonc");
  const exportLine = '"Builder": { "type": "durable-object", "storage": "sqlite" },';
  const upgradeLine = '"Upgrade": { "type": "durable-object", "storage": "sqlite" },';
  const template = await readFile(config, "utf8");
  expect(template).toContain(exportLine);
  await writeFile(config, template.replace(exportLine, `${exportLine}\n    ${upgradeLine}`));
  await appendFile(
    join(n1, "package/dist/worker.js"),
    '\nimport { DurableObject as UpgradeBase } from "cloudflare:workers";\nexport class Upgrade extends UpgradeBase {}\n',
  );
  run("tar", ["-czf", join(temp.path, "cloud-n1.tgz"), "package"], n1);
  const player = join(temp.path, "player-n1");
  await mkdir(player);
  run("tar", ["-xzf", packed.player, "-C", player], temp.path);
  await editJson(join(player, "package/aula-player.json"), (json) => {
    json["aula"] = next;
  });
  await editJson(join(player, "package/package.json"), (json) => {
    json["version"] = next;
  });
  run("tar", ["-czf", join(temp.path, "player-n1.tgz"), "package"], player);
  const players = { [version]: packed.player, [next]: join(temp.path, "player-n1.tgz") };

  const app = join(temp.path, "videos-app");
  run("node", [join(n, "package/dist/cli.js"), "init", app, "--language", "en"], temp.path);
  await install(app, join(temp.path, "cloud-n.tgz"), players);
  // This test checks the upgrade of the links and the data, not the sign-in of a private install:
  // a public install keeps the uploaded link open without a session.
  await setEnv(app, "VISIBILITY", "public");

  await test.step("a setting that .env does not have stops dev and deploy --dry-run before they write", async () => {
    await setEnv(app, "UPLOAD_SECRET", null);
    const error = "UPLOAD_SECRET is not set: add UPLOAD_SECRET=<a long random value> to .env";
    for (const args of [["dev"], ["deploy", "--dry-run"]]) {
      const { status, output } = aulaCloud(app, ...args);
      expect(status, output).toBe(1);
      expect(output).toContain(error);
    }
    expect(existsSync(join(app, ".aula-cloud/wrangler.jsonc"))).toBe(false);
    await setEnv(app, "UPLOAD_SECRET", SECRET);
  });

  await putHosted(app, manifest);
  await cloud.issuer;
  // The MCP client that gets each upload URL signs in its own browser context.
  const client = await browser.newContext();
  await using closeClient = { [Symbol.asyncDispose]: () => client.close() };
  let link = "";
  await test.step(`version ${version}: an upload gets the player of ${version} from npm, and D1 has its data`, async () => {
    expect(r2Has(app, `players/${version}/aula-player.json`)).toBe(false);
    await using dev = await aulaCloudDev(app, "aula-cloud-dev-n.log", { PLAYER_REGISTRY: cloud.registry.url });
    const answer = await upload(
      await uploadUrl((await signIn(client)).access),
      tar(await fixtureSite(join(temp.path, "first"), "two-columns")),
    );
    expect(answer.status, answer.text).toBe(201);
    link = answer.text.trim();
    expect(cloud.registry.requests).toContain(`/@beff/aula-player/-/aula-player-${version}.tgz`);
    // The D1 of the test, written by Wrangler from outside the Worker, once `dev` stops.
    await dev[Symbol.asyncDispose]();
    expect(r2Has(app, `players/${version}/aula-player.json`)).toBe(true);
    expect(r2Has(app, `players/${next}/aula-player.json`)).toBe(false);
    wrangler(app, [
      "d1",
      "execute",
      "aula-cloud",
      "--local",
      "--command",
      "INSERT INTO upgrade_test (note) VALUES ('from N')",
    ]);
  });

  await test.step(`npm install of ${next}, then deploy --dry-run prints the plan and writes nothing to the state`, async () => {
    await install(app, join(temp.path, "cloud-n1.tgz"), players);
    await setEnv(app, "CLOUDFLARE_ACCOUNT_ID", "the account of the test");
    await setEnv(app, "CLOUDFLARE_API_TOKEN", "the token of the test");
    await setEnv(app, "OIDC_CLIENT_SECRET", "the client secret of the test");
    const state = join(app, ".aula-cloud/.wrangler/state");
    const before = await folderHash(state);
    const { status, output } = aulaCloud(app, "deploy", "--dry-run");
    expect(status, output).toBe(0);
    for (const line of [
      `aula-cloud ${version} → ${next} (.aula-cloud/, nothing deployed)`,
      `  R2          ${String(hosted.length)} hosted files of en to copy`,
      "  D1          1 migration to apply: 0003_upgrade_test.sql",
      "--- wrangler.jsonc",
      `+     ${upgradeLine}`,
    ]) {
      expect(output, line).toContain(line);
    }
    expect(output).not.toContain("players");
    expect(await folderHash(state)).toBe(before);
  });

  await test.step(`version ${next}: the link of ${version} plays, an upload gets the player of ${next} from npm, and D1 has the data of ${version}`, async () => {
    expect(r2Has(app, `players/${next}/aula-player.json`)).toBe(false);
    const nextPackage = `/@beff/aula-player/-/aula-player-${next}.tgz`;
    expect(cloud.registry.requests).not.toContain(nextPackage);
    await cloud.registry.serve(next, join(temp.path, "player-n1.tgz"));
    await using dev = await aulaCloudDev(app, "aula-cloud-dev-n1.log", { PLAYER_REGISTRY: cloud.registry.url });
    await page.goto(link);
    expect(page.url()).toMatch(new RegExp(`^${MEDIA}/s/[a-z2-7]+/two-columns/$`));
    await plays(page);

    const nextSite = await fixtureSite(join(temp.path, "next-site"), "two-columns");
    const bundle = join(nextSite, "two-columns/aula-bundle.json");
    const source = await readFile(bundle, "utf8");
    expect(source).toContain(`"aula":"${version}"`);
    await writeFile(bundle, source.replace(`"aula":"${version}"`, `"aula":"${next}"`));
    const uploaded = await upload(await uploadUrl((await signIn(client)).access), tar(nextSite));
    expect(uploaded.status, uploaded.text).toBe(201);
    expect(cloud.registry.requests).toContain(nextPackage);
    // The fake player of version N+1 has the JavaScript of version N, which refuses a bundle of
    // N+1 (`bundle-version`), so the uploaded link is not played. The upload itself fetches and
    // stores the player, which this step checks below.

    await dev[Symbol.asyncDispose]();
    expect(r2Has(app, `players/${next}/aula-player.json`)).toBe(true);
    const rows = wrangler(app, [
      "d1",
      "execute",
      "aula-cloud",
      "--local",
      "--json",
      "--command",
      "SELECT note, later FROM upgrade_test",
    ]);
    expect(JSON.parse(rows)).toMatchObject([{ results: [{ note: "from N", later: null }] }]);
  });
});
