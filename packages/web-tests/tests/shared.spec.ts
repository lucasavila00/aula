import { videosTab } from "../test.ts";
import { expect, test } from "@playwright/test";
import { clickBrowser } from "../click-browser.ts";
import { FIXTURES } from "../fixtures.ts";
import { idleNarrators } from "../idle-narrator.ts";
import { fakeNarrator } from "../narrator-swap.ts";

// The output that `aula web` and `aula site` share (ADR 04), in a browser: this file runs on `aula web`
// in fixtures (the node group) and on the site that `aula site` in fixtures made, on a static server
// with no fallback to a page (the site group). The list, the media files in the page, and the
// isolation of the page. The HTTP answers and the files (the paths, the titles, the Open Graph
// tags, the site bundle, `media/`, the 404 of an unknown path, the splash, the headers) need no
// browser: web.test.ts and site.test.ts of @beff/aula-cli check them. The URL of each video and the
// title of the page are rules of the workspace (aula-player's workspace.test.ts); routes.spec.ts
// keeps one test of them in a browser. The narrator is a fake, so CI downloads no model.

/** The title of the site: the title of the AulaSeries of fixtures/index.ts. */
const SITE_TITLE = "Aula fixtures";

/** A path of a file of a package's kit (#922): fixtures/kit-logo/talk uses the kit logo-kit, a
 * link from fixtures/node_modules to kit-logo/logo-kit. The file has its real path (#1072). */
const LOGO = "kit-logo/logo-kit/brand/logo.svg";

/** The name of a video's button: its number, then its title. */
const numbered = (name: string): RegExp => new RegExp(`^\\d+\\. ${name.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`);

test("the list page lists the videos in the order and the sections of the layout", async ({ page }) => {
  await fakeNarrator(page, idleNarrators, 0);
  await page.goto("/");
  await expect(page).toHaveTitle(SITE_TITLE);
  await videosTab(page);
  // fixtures/series is a series in the series of fixtures/index.ts: its videos come under its
  // heading. Its draft (wip) is not in the list.
  await expect(page.getByRole("heading", { name: "Series" })).toBeVisible();
  const series = page.getByRole("list", { name: "Series" }).getByRole("button");
  await expect(series).toHaveCount(2);
  await expect(series.nth(0)).toHaveAccessibleName(numbered("Start Here"));
  await expect(series.nth(1)).toHaveAccessibleName(numbered("Next Steps"));
  const videos = page.getByRole("list", { name: "Videos" }).getByRole("button");
  await expect(videos.first()).toHaveAccessibleName(/^1\. /);
  for (const example of FIXTURES) {
    await expect(
      page.getByRole("list", { name: "Videos" }).getByRole("button", { name: numbered(example.title) }),
    ).toHaveCount(1);
  }
  await test.step("each video of the list shows its id under its title", async () => {
    const video = page.getByRole("list", { name: "Series" }).getByRole("button", { name: numbered("Next Steps") });
    const id = video.locator(".id");
    await expect(id).toBeVisible();
    await expect(id).toHaveText("next-steps");
    // Under the title: the id starts below the top of the title's line.
    const [button, line] = [await video.boundingBox(), await id.boundingBox()];
    expect(line?.y ?? 0).toBeGreaterThan((button?.y ?? 0) + 4);
  });
});

test("a video plays the clips of its embed rows and the file of its kit, and the page fetches no esbuild and no .ts source", async ({
  page,
}) => {
  await fakeNarrator(page, clickBrowser, 0);
  const read: { path: string; status: number }[] = [];
  page.on("response", (response) => {
    read.push({ path: new URL(response.url()).pathname, status: response.status() });
  });
  await page.goto("/");
  await expect(page.locator("main")).toHaveAttribute("data-playback", /^(paused|idle)$/);
  // The title card of fixtures/kit-logo/talk draws the logo file of its kit.
  await videosTab(page);
  await page
    .getByRole("list", { name: "Kit logo" })
    .getByRole("button", { name: /A Kit Logo/ })
    .click();
  await expect(page.locator("main")).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  await expect
    .poll(() => read.filter((r) => r.path.endsWith(`/${LOGO}`)).map((r) => r.status), { timeout: 60_000 })
    .toContain(200);
  // A project in a subfolder plays the clips of its embed rows, from its own folder (#593).
  await page.getByRole("button", { name: numbered("Embed Clip") }).click();
  const clip = page.locator("div.embed video");
  await expect(clip).toBeVisible({ timeout: 60_000 });
  await expect(clip).toHaveAttribute("src", /^blob:/);
  await expect(page.getByRole("alert")).toBeHidden();
  const paths = read.map((r) => r.path);
  expect(paths.some((p) => /^\/bundle-[0-9a-f]+\.json$/.test(p))).toBe(true);
  expect(paths).not.toContain("/bundle.json");
  expect(paths.filter((p) => /esbuild/i.test(p))).toEqual([]);
  expect(paths.filter((p) => p.endsWith(".ts"))).toEqual([]);
});

test.describe("cross-origin isolation (#933)", () => {
  // The other tests block service workers (playwright.config.ts).
  test.use({ serviceWorkers: "allow" });

  test("the page is isolated: by the headers of aula web on its first load, or by the service worker of a static host after one load again", async ({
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
    await page.goto("/");
    await videosTab(page);
    await expect(page.locator("nav ol button").first()).toBeVisible({ timeout: 60_000 });
    await expect.poll(() => page.evaluate(() => crossOriginIsolated), { timeout: 60_000 }).toBe(true);
    // `aula web` sends the headers (web.test.ts checks them): no service worker, and no load again.
    // isolation.spec.ts tests the service worker of a static host.
    expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)).toBe(0);
    expect(documents).toBe(1);
  });
});
