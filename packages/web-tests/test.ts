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

/** Selects the tab `tab` of `page` (#1202), so that its panel shows. A click event, found with a
 * CSS selector: it reaches the tab under the splash too, and reads no tree of roles. */
const selectTab = (page: Page, tab: "chapters" | "videos"): Promise<void> =>
  page.locator(`[role=tab][data-tab=${tab}]`).dispatchEvent("click");

/** Selects the Videos tab: its list of videos shows. */
export const videosTab = (page: Page): Promise<void> => selectTab(page, "videos");

/** Selects the Chapters tab: its list of chapters shows. */
export const chaptersTab = (page: Page): Promise<void> => selectTab(page, "chapters");
