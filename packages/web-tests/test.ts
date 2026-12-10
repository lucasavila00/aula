// The `test` of the web tests: Playwright's, with the hosts of the hosted files served from the
// asset cache (hosts.ts) in each context of the fixtures. A test that makes its own page or
// context calls `serveHosts` on it.
import { type Page, test as base } from "@playwright/test";

import { serveHosts } from "./hosts.ts";

export { expect } from "@playwright/test";

export const test = base.extend({
  context: async ({ context }, use) => {
    await serveHosts(context);
    await use(context);
  },
});

/** Opens the list of videos of `page` with the series button over the title (#1260), when it is
 * not open. A click event, found with a CSS selector: it reaches the button under the splash too,
 * and reads no tree of roles. */
export async function videosTab(page: Page): Promise<void> {
  const series = page.locator(".series[data-tab=videos]");
  if ((await series.getAttribute("aria-expanded")) !== "true") await series.dispatchEvent("click");
}

/** Selects the Chapters tab of the video (#1202): its list of chapters shows. */
export const chaptersTab = (page: Page): Promise<void> =>
  page.locator("[role=tab][data-tab=chapters]").dispatchEvent("click");
