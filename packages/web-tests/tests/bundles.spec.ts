import { cp, mkdtempDisposable } from "node:fs/promises";
import { type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, type Page, test } from "@playwright/test";

import { fileHeaders, sendFile, siteServer } from "../site-server.ts";
import { fixtureSiteList } from "../site-names.ts";
import { FIXTURES_SITE } from "../sites.ts";

// Each video of a site is a bundle folder (`<video>/`: the clips of `media/`). A server of the test
// serves the site of the fixtures with the bundle of a video with a clip at another folder.

/** The video of the test. */
const VIDEO = "embed-clip";

/** Answers `response` with the JSON `json`. */
function sendJson(response: ServerResponse, json: unknown): void {
  response.writeHead(200, fileHeaders("a.json"));
  response.end(JSON.stringify(json));
}

/** Waits until the build of the page is done, and plays. */
async function plays(page: Page): Promise<void> {
  const main = page.locator("main");
  await expect(main).toHaveAttribute("data-working", "false", { timeout: 120_000 });
  await page.locator("main .play").click();
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  await expect(page.getByRole("alert")).toBeHidden();
}

/** The folder of the copy of the bundle, at another depth than the folder of the video. */
const MOVED = "/elsewhere/deep/embed-clip/";

test("a copy of the bundle folder of a video at another depth plays, with the same bytes and no file of the old folder", async ({
  page,
}) => {
  await using copy = await mkdtempDisposable(join(tmpdir(), "aula-bundle-"));
  await cp(join(FIXTURES_SITE, VIDEO), copy.path, { recursive: true });
  const { name, list } = fixtureSiteList();
  // The site list names the copy as the bundle folder of the video. No file of the copy changes.
  for (const video of list.playlists.flatMap((playlist) => playlist.videos))
    if (video.id === VIDEO) video.bundle = MOVED.slice(1);
  const asked: string[] = [];
  await using site = await siteServer(FIXTURES_SITE, (path, response) => {
    asked.push(path);
    if (path === `/${name}`) {
      sendJson(response, list);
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
  // The clips load with their chapter: before the video plays, and hidden.
  const clips = page.locator("div.embed video");
  await expect(clips).toHaveCount(2, { timeout: 60_000 });
  for (const clip of await clips.all()) {
    await expect(clip).toHaveAttribute("src", /^blob:/);
    await expect(clip).toBeHidden();
  }
  await expect(page.locator("main")).not.toHaveAttribute("data-playback", "playing");
  expect(asked.some((path) => path.startsWith(`${MOVED}media/`))).toBe(true);
  await plays(page);
  await expect(page.locator("div.embed:not([hidden]) video")).toBeVisible({ timeout: 60_000 });
  expect(asked.filter((path) => path.startsWith(`/${VIDEO}/`) && !path.endsWith("/"))).toEqual([]);
});
