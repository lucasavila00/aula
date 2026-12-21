import { cp, mkdtempDisposable, readdir, readFile } from "node:fs/promises";
import { type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, type Page, test } from "@playwright/test";

import { fileHeaders, sendFile, siteServer } from "../site-server.ts";
import { FIXTURES_SITE } from "../sites.ts";

// Each video of a site is a bundle folder (`<video>/`: `aula-bundle.json`, `code/`, `media/`).
// A server of the test serves the site of the fixtures with a change: the bundle of two-columns is
// at another folder, or its manifest is of another format or another version of aula.

/** The video of the tests. */
const VIDEO = "two-columns";

/** The site list of the site of the fixtures, as JSON. */
async function siteList(): Promise<{ name: string; json: unknown }> {
  const name = (await readdir(FIXTURES_SITE)).find((file) => /^site-[0-9a-f]+\.json$/.test(file));
  if (name == null) throw new Error(`the site in ${FIXTURES_SITE} has no site list`);
  return { name, json: JSON.parse(await readFile(join(FIXTURES_SITE, name), "utf8")) };
}

/** Answers `response` with the JSON `json`. */
function sendJson(response: ServerResponse, json: unknown): void {
  response.writeHead(200, fileHeaders("a.json"));
  response.end(JSON.stringify(json));
}

/** Waits until the build of the page is done, and plays. */
async function plays(page: Page): Promise<void> {
  const main = page.locator("main");
  await expect(main).toHaveAttribute("data-build", "done", { timeout: 120_000 });
  await page.locator("main .play").click();
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  await expect(page.getByRole("alert")).toBeHidden();
}

/** The folder of the copy of the bundle, at another depth than the folder of the video. */
const MOVED = "/elsewhere/deep/two-columns/";

test("a copy of the bundle folder of a video at another depth plays, with the same bytes and no file of the old folder", async ({
  page,
}) => {
  await using copy = await mkdtempDisposable(join(tmpdir(), "aula-bundle-"));
  await cp(join(FIXTURES_SITE, VIDEO), copy.path, { recursive: true });
  const list = await siteList();
  // The site list names the copy as the bundle folder of the video. No file of the copy changes.
  const right = Reflect.get(Object(list.json), "right");
  const videos: { id: string; bundle: string }[] = Reflect.get(Object(Reflect.get(Object(right), "paths")), "videos");
  for (const video of videos) if (video.id === VIDEO) video.bundle = MOVED.slice(1);
  const asked: string[] = [];
  await using site = await siteServer(FIXTURES_SITE, (path, response) => {
    asked.push(path);
    if (path === `/${list.name}`) {
      sendJson(response, list.json);
      return true;
    }
    if (path.startsWith(MOVED)) {
      sendFile(response, join(copy.path, path.slice(MOVED.length)));
      return true;
    }
    if (path.startsWith(`/${VIDEO}/`) && !path.endsWith(".html") && !path.endsWith("/")) {
      response.writeHead(404);
      response.end();
      return true;
    }
    return false;
  });
  await page.goto(`${site.url}${VIDEO}/`);
  await plays(page);
  expect(asked).toContain(`${MOVED}aula-bundle.json`);
  expect(asked.filter((path) => path.startsWith(`/${VIDEO}/`) && !path.endsWith("/"))).toEqual([]);
});

for (const [change, message] of [
  [{ format: 2 }, `the bundle of the video ${VIDEO} has the format 2, and this player reads the format 1`],
  [{ aula: "0.0.1" }, `aula 0.0.1 made the bundle of the video ${VIDEO}, and this player is aula`],
] as const) {
  test(`the player refuses a manifest with ${JSON.stringify(change)}`, async ({ page }) => {
    const manifest: unknown = JSON.parse(await readFile(join(FIXTURES_SITE, VIDEO, "aula-bundle.json"), "utf8"));
    await using site = await siteServer(FIXTURES_SITE, (path, response) => {
      if (path !== `/${VIDEO}/aula-bundle.json`) return false;
      sendJson(response, { ...Object(manifest), ...change });
      return true;
    });
    await page.goto(`${site.url}${VIDEO}/`);
    const alert = page.getByRole("alert");
    await expect(alert).toContainText(message, { timeout: 120_000 });
    await expect(alert).toContainText("aula build");
    await expect(page.locator("main")).toHaveAttribute("data-build", "failed");
  });
}
