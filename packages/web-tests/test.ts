// The `test` of the spec files that run in WebKit (`BROWSERS_OF` of groups.ts), and helpers of the
// web tests that several spec files use.
import { type Page, test as base } from "@playwright/test";

/** Playwright's `test`, where WebKit does not lose the first load of a page.
 *
 * Every page of aula has `Cross-Origin-Opener-Policy: same-origin`, so WebKit moves its first load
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
