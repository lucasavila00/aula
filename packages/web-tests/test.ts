// The `test` of the spec files that run in WebKit (`BROWSERS_OF` of groups.ts), and helpers of the
// web tests that several spec files use.
import { type Locator, type Page, test as base } from "@playwright/test";

/** Playwright's `test`, where WebKit does not lose the first load of a page.
 *
 * A page whose browser speaks has `Cross-Origin-Opener-Policy: same-origin`, so WebKit moves its first load
 * to a new web process when the answer arrives. The old process also reports that the load started.
 * When this report is later than the answer, WebKit takes it for another load and cancels the move:
 * the page stays blank, and `goto` waits for ever (https://bugs.webkit.org/show_bug.cgi?id=325840).
 * A route holds the first request of each page until WebKit has that report, and then lets the
 * request go to the server unchanged. The next requests have no route. Remove this fixture when
 * Playwright ships a WebKit with the fix. */
export const test = base.extend<object, { firstLoads: undefined }>({
  firstLoads: [
    async ({ browser, browserName }, use) => {
      if (browserName === "webkit") {
        browser.on("context", (context) => {
          context.on("page", (page) => {
            void page.route("**/*", (route) => route.fallback(), { times: 1 });
          });
        });
      }
      await use(undefined);
    },
    { scope: "worker", auto: true },
  ],
});

/** The path of the site root on its host. */
export const rootOf = (baseURL: string | undefined | null): string => {
  if (baseURL == null) throw new Error("the project has no baseURL");
  return new URL(baseURL).pathname;
};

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
