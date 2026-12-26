// A host of players, as the tests make one: the list of the videos of the site of the fixtures
// with each bundle at a path of the host, and the page of a video of that site, which points at the
// list (player-package.spec.ts).
import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { expect, type FrameLocator, type Page } from "@playwright/test";
import type { SiteList } from "aula-engine";
import type { PageData } from "aula-engine/site";

import { fixtureSiteList } from "./site-names.ts";
import { FIXTURES_SITE } from "./sites.ts";

/** Where the host puts what the page loads: its base (the folder of the player), its list, the
 * folder of the bundle of each video (other videos of the list get a folder with nothing) and the
 * folder of the hosted files (`aula-cdn/` of the site of the fixtures), and the folder of the saved files (`aula-mix/`).
 * Each is a path. */
export interface HostPaths {
  base: string;
  list: string;
  bundles: Readonly<Record<string, string>>;
  hosted: string;
  mix: string;
}

/** The list of the host, and the page of a video of the site of the fixtures with the paths of the host. */
export async function hostPage(paths: HostPaths): Promise<{ list: SiteList; html: string }> {
  const { list } = fixtureSiteList();
  for (const video of list.playlists.flatMap((playlist) => playlist.videos))
    video.bundle = paths.bundles[video.id] ?? "/nowhere/";
  const hosted = (url: string): string => `${paths.hosted}${url.replace(/^aula-cdn\//, "")}`;
  for (const file of list.hosted) file.url = hosted(file.url);
  const built = await readFile(join(FIXTURES_SITE, "two-columns/index.html"), "utf8");
  const [, before = "", json = "", after = ""] =
    /^(.*<script id="aula-page" type="application\/json">)(.*?)(<\/script>.*)$/s.exec(built) ?? [];
  const data: PageData = JSON.parse(json);
  if (data.live == null || data.host.kind !== "static") throw new Error("the site of the fixtures has no live voice");
  data.list = paths.list;
  data.live.url = hosted(data.live.url);
  data.host.saved.mixFolder = paths.mix;
  const html = `${before}${JSON.stringify(data)}${after}`.replace(
    '<base href="../" />',
    `<base href="${paths.base}" />`,
  );
  expect(html).toContain(`<base href="${paths.base}" />`);
  return { list, html };
}

/** Waits until the sound of the page (or of the player in a frame) is made, and plays. A page of
 * the app shows the player in an iframe: `plays` goes into the iframe when the page has one. */
export async function plays(page: Page | FrameLocator): Promise<void> {
  let frame: Page | FrameLocator = page;
  if ("goto" in page && (await page.locator("iframe").count()) > 0) frame = page.frameLocator("iframe");
  const main = frame.locator("main");
  await expect(main).toHaveAttribute("data-working", "false", { timeout: 120_000 });
  await frame.locator("main .play").click();
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  await expect(frame.getByRole("alert")).toBeHidden();
}
