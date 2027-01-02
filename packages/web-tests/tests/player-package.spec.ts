import { join } from "node:path";

import { expect, test } from "@playwright/test";

import { showClip } from "../controls.ts";
import { hostPage, plays } from "../host-page.ts";
import { fileHeaders, sendFile, siteServer } from "../site-server.ts";
import { FIXTURES_SITE } from "../sites.ts";

// The page of a video as a host of players uses it: the host serves the files of the player and the saved files of the
// videos at paths of its own, and gives the page these paths. The page and each file are the ones of the site of the
// fixtures.

/** The folder of the saved files on the host. */
const MIX = "/b/k3j9/";
const LIST = "/v/k3j9/site.json";

test("a host gives the page of a video its files at other paths: the video plays, and so do its clips", async ({
  page,
}) => {
  const base = "/player/";
  const { list, html } = await hostPage({ base, list: LIST, hosted: "/aula-cdn/", mix: MIX });
  const asked: string[] = [];
  await using host = await siteServer(FIXTURES_SITE, (path, response) => {
    asked.push(path);
    if (path === LIST) {
      response.writeHead(200, fileHeaders("a.json"));
      response.end(JSON.stringify(list));
    } else if (path.startsWith(base) && path.endsWith("/")) {
      response.writeHead(200, fileHeaders("a.html"));
      response.end(html);
    } else if (path.startsWith(base)) {
      sendFile(response, join(FIXTURES_SITE, path.slice(base.length)));
    } else if (path.startsWith(MIX)) {
      sendFile(response, join(FIXTURES_SITE, "aula-mix", path.slice(MIX.length)));
    } else if (path.startsWith("/aula-cdn/")) {
      sendFile(response, join(FIXTURES_SITE, path));
    } else {
      response.writeHead(404);
      response.end();
    }
    return true;
  });
  await page.goto(`${host.url}${base.slice(1)}two-columns/`);
  await plays(page);
  await page.goto(`${host.url}${base.slice(1)}embed-clip/`);
  // The clips load with their chapter: before the video plays, and hidden.
  const clips = page.locator("div.embed video");
  await expect(clips).toHaveCount(2, { timeout: 60_000 });
  for (const clip of await clips.all()) {
    await expect(clip).toHaveAttribute("src", /^blob:/);
    await expect(clip).toBeHidden();
  }
  await expect(page.locator("main")).not.toHaveAttribute("data-playback", "playing");
  const copies = asked.filter((path) => path.startsWith(MIX) && path.includes("."));
  expect(copies).toContainEqual(expect.stringMatching(/^\/b\/k3j9\/[0-9a-f]{64}\.(mp4|webm)$/));
  await showClip(page, page.locator("div.embed:not([hidden])").first());
  await plays(page);
  await expect(page.locator("div.embed:not([hidden]) video")).toBeVisible({ timeout: 60_000 });
});
