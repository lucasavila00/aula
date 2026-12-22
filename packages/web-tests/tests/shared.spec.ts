import { videosTab } from "../test.ts";
import { expect, test } from "@playwright/test";
import { clickBrowser } from "../click-browser.ts";
import { FIXTURES } from "../fixtures.ts";
import { idleNarrators } from "../idle-narrator.ts";
import { fakeNarrator } from "../narrator-swap.ts";
import { fastNarrators } from "../fast-narrator.ts";
import { manifestUrl } from "../site-names.ts";

// The output that `aula dev` and `aula build` share (ADR 04), in a browser: this file runs on `aula dev`
// in fixtures (the node group) and on the site that `aula build` in fixtures made, on a static server
// with no fallback to a page (the site group). The landing page, the media files in the page, and the
// isolation of the page. The HTTP answers and the files (the paths, the titles, the Open Graph
// tags, the site list, `media/`, the 404 of an unknown path, the splash, the headers) need no
// browser: dev.test.ts and build.test.ts of @beff/aula-cli check them. The URL of each video and the
// title of the page are rules of the workspace (aula-player's workspace.test.ts); routes.spec.ts
// keeps one test of them in a browser. The narrator is a fake, so CI downloads no model.

/** The title of the site: the title of the AulaLibrary of fixtures/index.ts. */
const SITE_TITLE = "Aula fixtures";

/** A path of a file of a package's kit (#922): fixtures/kit-logo/talk uses the kit logo-kit, a
 * link from fixtures/node_modules to kit-logo/logo-kit. The manifest of the video names the file by its
 * real path (#1072). */
const LOGO = "kit-logo/logo-kit/brand/logo.svg";

/** The name of a video's button: its number, then its title. */
const numbered = (name: string): RegExp => new RegExp(`^\\d+\\. ${name.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`);

/** The series rows of fixtures/index.ts (an AulaLibrary) that these tests use: the heading of each row. */
const USED_SERIES = ["Series", "Short", "Layouts and clips"];

test("the landing page of the library: its title, Play the first video, a row for each series with a card for each video; a card plays its video at its URL", async ({
  page,
}) => {
  await fakeNarrator(page, fastNarrators, 50);
  await page.goto("/");
  await expect(page).toHaveTitle(SITE_TITLE);
  const landing = page.locator(".landing");
  await expect(landing.getByRole("heading", { level: 1 })).toHaveText(SITE_TITLE);
  await expect(landing.locator("header p")).toHaveText(
    "The fixture videos of aula: the tests, the docs and the bench use them.",
  );
  await expect(landing.locator("header .play")).toHaveText("Play the first video");
  await expect(landing.locator("header .play")).toHaveAttribute("data-id", "bank-funding-and-solvency");
  await expect(landing.locator("header .counts")).toHaveText(/^\d+ series · \d+ videos$/);
  // A page of the list: the player is hidden, and no video is chosen.
  await expect(page.locator("main")).toHaveAttribute("data-view", "list");
  await expect(page.locator("main > .player")).toBeHidden();
  await expect(page.locator(".side")).toHaveCount(0);
  await test.step("a row for each series of fixtures/index.ts; a card for each listed video, with its number in its series and its count of chapters", async () => {
    for (const title of USED_SERIES) {
      const found = landing
        .locator(".series-row")
        .filter({ has: page.getByRole("heading", { name: title, exact: true }) });
      await expect(found).toHaveCount(1);
    }
    const row = landing.locator(".series-row").filter({ has: page.getByRole("heading", { name: "Series" }) });
    await expect(row.locator(".see-series")).toHaveText("See the series");
    await expect(row.locator(".see-series")).toHaveAttribute("href", "/series/");
    // The draft of fixtures/series (wip) has no card.
    const cards = row.locator(".card");
    await expect(cards).toHaveCount(2);
    await expect(cards.nth(0).locator(".title")).toHaveText("1. Start Here");
    await expect(cards.nth(0)).toContainText("1 chapter");
    await expect(cards.nth(1).locator(".title")).toHaveText("2. Next Steps");
    await expect(cards.nth(1)).toHaveAttribute("href", "/next-steps/");
    await expect(landing.locator('.card[data-id="wip"]')).toHaveCount(0);
    for (const example of FIXTURES) await expect(landing.locator(`.card[data-id="${example.name}"]`)).toHaveCount(1);
  });
  await test.step("a row with more cards than fit has an arrow at each edge with cards past it; a row whose cards fit has none", async () => {
    const layouts = landing
      .locator(".series-row")
      .filter({ has: page.getByRole("heading", { name: "Layouts and clips" }) });
    const short = landing.locator(".series-row").filter({ has: page.getByRole("heading", { name: "Short" }) });
    await expect(short.locator(".more")).toBeHidden();
    await expect(short.locator(".previous")).toBeHidden();
    const more = layouts.locator(".more");
    await expect(more).toBeVisible();
    await expect(more).toHaveAccessibleName("Next videos of Layouts and clips");
    const previous = layouts.locator(".previous");
    const cards = layouts.locator(".cards");
    // At the start, only the right arrow.
    await expect(previous).toBeHidden();
    // In the middle, the two arrows.
    await cards.evaluate((row) => {
      row.scrollLeft = (row.scrollWidth - row.clientWidth) / 2;
    });
    await expect(previous).toBeVisible();
    await expect(previous).toHaveAccessibleName("Previous videos of Layouts and clips");
    await expect(more).toBeVisible();
    // Enter on the right arrow goes to the end: that arrow goes away, and the left one gets the focus.
    await more.press("Enter");
    await expect(more).toBeHidden();
    await expect(previous).toBeFocused();
    await expect
      .poll(() => cards.evaluate((row) => row.scrollWidth - row.clientWidth - row.scrollLeft))
      .toBeLessThanOrEqual(1);
    // The left arrow goes back to the start in the same way.
    await cards.evaluate((row) => {
      row.scrollLeft = row.clientWidth / 2;
    });
    await expect(more).toBeVisible();
    await previous.press("Enter");
    await expect(previous).toBeHidden();
    await expect(more).toBeFocused();
    await expect.poll(() => cards.evaluate((row) => row.scrollLeft)).toBeLessThanOrEqual(1);
  });
  await test.step("a click on a card plays its video at its URL, with the series of the video in the playlist box", async () => {
    await landing.locator('.card[data-id="short-formula"]').click();
    await expect(page).toHaveURL((url) => url.pathname === "/short-formula/");
    await expect(page.locator("main")).toHaveAttribute("data-view", "video");
    await expect(page.locator("main")).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
    await expect(page.locator(".playlist .series-name")).toHaveText("Short");
    await expect(page.locator(".playlist .video-meta")).toHaveText("Video 2 of 2");
    await videosTab(page);
    const rows = page.getByRole("list", { name: "Videos" }).getByRole("button");
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toHaveAccessibleName(numbered("Short Dot"));
    await expect(rows.nth(0).locator(".chapters-count")).toHaveText("1 chapter");
    await expect(page.locator(".all-videos")).toHaveText("All videos");
  });
});

test("on a phone, the rows of the landing page have no arrow: they move with the finger", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await fakeNarrator(page, idleNarrators, 0);
  await page.goto("/");
  const layouts = page.locator(".series-row").filter({ has: page.getByRole("heading", { name: "Layouts and clips" }) });
  await expect(layouts.locator(".card")).toHaveCount(8);
  // The row has more cards than fit, and scrolls sideways.
  expect(await layouts.locator(".cards").evaluate((cards) => cards.scrollWidth > cards.clientWidth)).toBe(true);
  const rows = await page.locator(".landing .series-row").count();
  expect(rows).toBeGreaterThanOrEqual(USED_SERIES.length);
  await expect(page.locator(".landing .more")).toHaveCount(rows);
  for (const arrow of await page.locator(".landing :is(.previous, .more)").all()) await expect(arrow).toBeHidden();
  // The page itself does not scroll sideways.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("a video plays the clips of its embed rows and the file of its kit, and the page fetches no esbuild and no .ts source", async ({
  page,
}) => {
  await fakeNarrator(page, clickBrowser, 0);
  const read: { path: string; status: number }[] = [];
  page.on("response", (response) => {
    read.push({ path: new URL(response.url()).pathname, status: response.status() });
  });
  await page.goto("/own-logo/");
  await expect(page.locator("main")).toHaveAttribute("data-playback", /^(paused|idle)$/);
  // The title card of fixtures/kit-logo/talk draws the logo file of its kit.
  await videosTab(page);
  await page
    .getByRole("list", { name: "Videos" })
    .getByRole("button", { name: /A Kit Logo/ })
    .click();
  await expect(page.locator("main")).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  const manifest = await manifestUrl(new URL("/talk/", page.url()).href, async (url) =>
    (await page.request.get(url)).text(),
  );
  const { media }: { media: Record<string, string> } = await (await page.request.get(manifest)).json();
  const logo = new URL(media[LOGO] ?? "", manifest).pathname;
  expect(logo).toMatch(/\/talk\/media\/.*\/logo-[0-9a-f]{8}\.svg$/);
  await expect.poll(() => read.filter((r) => r.path === logo).map((r) => r.status), { timeout: 60_000 }).toContain(200);
  // A project in a subfolder plays the clips of its embed rows, from its own folder (#593). It is
  // in another series: "All videos" goes back to the landing page, where its card plays it.
  await page.locator(".all-videos").click();
  await page.locator('.landing .card[data-id="embed-clip"]').click();
  const clip = page.locator("div.embed video");
  await expect(clip).toBeVisible({ timeout: 60_000 });
  await expect(clip).toHaveAttribute("src", /^blob:/);
  await expect(page.getByRole("alert")).toBeHidden();
  const paths = read.map((r) => r.path);
  expect(paths.some((p) => /^\/site-[0-9a-f]+\.json$/.test(p))).toBe(true);
  expect(paths).not.toContain("/site.json");
  expect(paths.filter((p) => /esbuild/i.test(p))).toEqual([]);
  expect(paths.filter((p) => p.endsWith(".ts"))).toEqual([]);
});

test.describe("cross-origin isolation (#933)", () => {
  // The other tests block service workers (playwright.config.ts).
  test.use({ serviceWorkers: "allow" });

  test("the page is isolated: by the headers of aula dev on its first load, or by the service worker of a static host after one load again", async ({
    page,
  }) => {
    // On the static site, isolation.spec.ts makes each check of this test: the list shows, and the
    // service worker isolates the page after one load again (#1035).
    test.skip(test.info().project.name.startsWith("site-"), "isolation.spec.ts checks the static site");
    await fakeNarrator(page, idleNarrators, 0);
    let documents = 0;
    page.on("request", (request) => {
      if (request.resourceType() === "document") documents += 1;
    });
    await page.goto("/bank-funding-and-solvency/");
    await videosTab(page);
    await expect(page.locator("nav ol button").first()).toBeVisible({ timeout: 60_000 });
    await expect.poll(() => page.evaluate(() => crossOriginIsolated), { timeout: 60_000 }).toBe(true);
    // `aula dev` sends the headers (dev.test.ts checks them): no service worker, and no load again.
    // isolation.spec.ts tests the service worker of a static host.
    expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)).toBe(0);
    expect(documents).toBe(1);
  });
});
