// Helpers of the web tests that several spec files use.
import type { Page } from "@playwright/test";

/** Opens the list of videos of `page` with the header of the playlist box (#1260), when it is not
 * open. A click event, found with a CSS selector: it reaches the button under the splash too,
 * and reads no tree of roles. */
export async function videosTab(page: Page): Promise<void> {
  const series = page.locator(".playlist .series");
  if ((await series.getAttribute("aria-expanded")) !== "true") await series.dispatchEvent("click");
}

/** Selects the Chapters tab of the video (#1202): its list of chapters shows. */
export const chaptersTab = (page: Page): Promise<void> =>
  page.locator("[role=tab][data-tab=chapters]").dispatchEvent("click");
