// Helpers of the web tests that several spec files use.
import type { Locator, Page } from "@playwright/test";

/** Goes from the page of a video up to the page of its playlist. A click event: it reaches the link
 * under the splash too. */
export async function openPlaylist(page: Page): Promise<void> {
  await page.locator(".side .up-link").dispatchEvent("click");
  await page.locator(".playlist-page").waitFor();
}

/** The rows of the videos on the page of a playlist: a click plays the video. */
export const playlistItems = (page: Page): Locator => page.locator(".playlist-page .item");

/** The view switch of the page of a video: its links have the role of a tab. */
export const views = (page: Page): Locator => page.getByRole("tablist", { name: "Views" });

/** Selects the Chapters tab of the video (#1202): its list of chapters shows. */
export const chaptersTab = (page: Page): Promise<void> =>
  page.locator("[role=tab][data-tab=chapters]").dispatchEvent("click");

/** Waits until `check` returns a truthy value in `page`, checking it every 50 ms. Playwright's
 * default polls on requestAnimationFrame, and Playwright's WebKit on Linux can stop painting (and
 * so stop rAF) while the page runs on (#1565): an interval sees the page's real state. */
export async function waitForPage<Arg>(
  page: Page,
  check: Parameters<typeof page.waitForFunction<unknown, Arg>>[0],
  arg: Arg,
  options?: { timeout?: number | null | undefined } | null | undefined,
): Promise<void> {
  const timeout = options?.timeout;
  await page.waitForFunction(check, arg, timeout == null ? { polling: 50 } : { polling: 50, timeout });
}
