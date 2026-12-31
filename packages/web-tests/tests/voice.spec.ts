import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { expect, type Page } from "@playwright/test";
import { HOSTED_ORIGIN } from "aula-engine/site";
import { hostedFile, voiceFiles } from "aula-engine/test";

import { siteServer } from "../site-server.ts";
import { recordSound } from "../sound-recorder.ts";
import { test } from "../test.ts";

// The page of the website that speaks the text of a person (`voice/`), with the public API of @beff/aula-voice: the real page, worker and
// models. The host of aula is the asset cache.

/** The files of the English voice on the host. */
const FILES = Object.values(voiceFiles("en"));

/** The samples of the sound that the page played, without those at 0. */
const heard = (page: Page): Promise<number> =>
  page.evaluate(() => window.played.flatMap(({ samples }) => [...samples]).filter((sample) => sample !== 0).length);

test("a page speaks the text of a person, keeps the files of the voice, and drops the older ones", async ({
  page,
  context,
}, testInfo) => {
  const folder = testInfo.outputPath("site");
  const root = fileURLToPath(new URL("../../..", import.meta.url));
  const built = spawnSync("pnpm", ["--filter", "aula-homepage", "build", folder], { cwd: root, encoding: "utf8" });
  expect([built.status, built.stderr]).toEqual([0, ""]);
  await using site = await siteServer(folder, () => false);
  const asked: string[] = [];
  await context.route(`${HOSTED_ORIGIN}/**`, async (route) => {
    const url = route.request().url();
    asked.push(url);
    const key = url.slice(`${HOSTED_ORIGIN}/aula-cdn/`.length);
    await route.fulfill({
      body: Buffer.from(await hostedFile({ key })),
      headers: { "Access-Control-Allow-Origin": "*", "Content-Type": "application/octet-stream" },
    });
  });
  await page.addInitScript(recordSound);
  const listen = page.getByRole("button", { name: "Listen" });
  const text = page.getByRole("textbox", { name: "Text" });
  const urls = FILES.map(({ key }) => `${HOSTED_ORIGIN}/aula-cdn/${key}`);
  const older = urls.map((url) => url.replace(/-[0-9a-f]+(\.\w+)$/, "-00000000$1"));
  const other = `${HOSTED_ORIGIN}/aula-cdn/another-00000000.wav`;
  const kept = (): Promise<string[]> =>
    page.evaluate(async () => (await (await caches.open("aula-assets")).keys()).map(({ url }) => url).toSorted());

  // It stays open: WebKit drops the kept files of a private session when its last page closes.
  const docs = await context.newPage();
  await docs.goto(`${site.url}docs/`);
  await docs.evaluate(
    async (all) => {
      const cache = await caches.open("aula-assets");
      for (const url of all) await cache.put(url, new Response("an older file"));
    },
    [...older, other],
  );
  await page.goto(`${site.url}voice/`);
  await expect(listen).toBeEnabled({ timeout: 10_000 });
  expect(asked.toSorted()).toEqual(urls.toSorted());
  expect(await kept()).toEqual([...urls, other].toSorted());

  // To the end of the sound.
  await text.fill("Hello to all.");
  await listen.click();
  await expect(page.getByRole("button", { name: "Stop" })).toBeVisible();
  await expect(listen).toBeVisible({ timeout: 10_000 });
  const played = await heard(page);
  expect(played).toBeGreaterThan(0.5 * (await page.evaluate(() => window.playedRate)));

  // A stop, a long time before the end.
  await text.fill("A bank keeps a part of each deposit. ".repeat(20));
  await listen.click();
  await expect.poll(() => heard(page)).toBeGreaterThan(played);
  await page.getByRole("button", { name: "Stop" }).click();
  await expect(listen).toBeVisible();

  // A text that aula cannot read, and then another one.
  await text.fill("");
  await listen.click();
  await expect(page.getByText("the text has no words")).toBeVisible();
  await text.fill("Yes.");
  await expect(page.getByText("the text has no words")).toHaveCount(0);

  // The second visit downloads nothing.
  await page.reload();
  await expect(listen).toBeEnabled({ timeout: 10_000 });
  expect(asked).toHaveLength(urls.length);
});
