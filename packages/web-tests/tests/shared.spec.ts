import type { Page } from "@playwright/test";

import { expect, test } from "../test.ts";
import { clickBrowser } from "../click-browser.ts";
import { EXAMPLES } from "../examples.ts";
import { fastNarrators } from "../fast-narrator.ts";
import { idleNarrators } from "../idle-narrator.ts";
import { fakeNarrator } from "../narrator-swap.ts";

// The output that `aula web` and `aula site` share (ADR 04), in a browser: this file runs on `aula
// web examples` (the node group) and on the site that `aula site examples` made, on a static server
// with no fallback to a page (the site group). The list, the URL of each video, the media files in
// the page, and the isolation of the page. The HTTP answers and the files (the paths, the titles,
// the Open Graph tags, `bundle.json`, `media/`, the 404 of an unknown path, the splash, the
// headers) need no browser: web.test.ts and site.test.ts of aula-cli-src check them. The narrator
// is a fake, so CI downloads no model.

const [first] = EXAMPLES;
if (!first) throw new Error("no example project");

/** The title of the site: the title of the defineSeries of examples/index.ts. */
const SITE_TITLE = "Aula examples";

/** A path of a file of a package's kit (#922): examples/kit-logo/talk uses the kit logo-kit. */
const LOGO = "node_modules/logo-kit/brand/logo.svg";

/** The name of a video's button: its number, then its title. */
const numbered = (name: string): RegExp => new RegExp(`^\\d+\\. ${name.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`);

/** The button of the chosen video in the list. */
const chosen = (page: Page) => page.locator("nav ol button.on");

test("the list page lists the videos in the order and the sections of the layout", async ({ page }) => {
  await fakeNarrator(page, idleNarrators);
  await page.goto("/");
  await expect(page).toHaveTitle(SITE_TITLE);
  // examples/series is a series in the series of examples/index.ts: its videos come under its
  // heading. Its draft (wip) is not in the list.
  await expect(page.getByRole("heading", { name: "Series" })).toBeVisible();
  const series = page.getByRole("list", { name: "Series" }).getByRole("button");
  await expect(series).toHaveCount(2);
  await expect(series.nth(0)).toHaveAccessibleName(numbered("Start Here"));
  await expect(series.nth(1)).toHaveAccessibleName(numbered("Next Steps"));
  const videos = page.getByRole("list", { name: "Videos" }).getByRole("button");
  await expect(videos.first()).toHaveAccessibleName(/^1\. /);
  for (const example of EXAMPLES) {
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

test("the URL of a video opens it; a click puts the URL and the title of the video in the page, and back returns to the list", async ({
  warmPage: page,
}) => {
  // A narrator that answers: the splash covers the page until the first picture of the video.
  await fakeNarrator(page, fastNarrators, 50);
  await test.step("a video page plays its video with a fake narrator", async () => {
    await page.goto("/next-steps/");
    await expect(chosen(page)).toHaveAccessibleName(numbered("Next Steps"));
    await expect(page.locator("main")).toHaveAttribute("data-build", "done", { timeout: 120_000 });
    await page.locator("main .play").click();
    await expect(page.locator("main")).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
    await expect(page.getByRole("alert")).toBeHidden();
  });
  await page.goto("/embed-clip/");
  await expect(chosen(page)).toHaveAccessibleName(/Embed Clip$/);
  await expect(page).toHaveTitle("Embed Clip");
  await page.getByRole("button", { name: numbered(first.title) }).click();
  await expect(page).toHaveURL((url) => url.pathname === `/${first.name}/`);
  await expect(chosen(page)).toHaveAccessibleName(new RegExp(`${first.title}$`));
  await expect(page).toHaveTitle(first.title);
  await page.goBack();
  await expect(page).toHaveURL((url) => url.pathname === "/embed-clip/");
  await expect(chosen(page)).toHaveAccessibleName(/Embed Clip$/);
  await expect(page).toHaveTitle("Embed Clip");
  await page.goto("/");
  await page.getByRole("button", { name: numbered("Next Steps") }).click();
  await expect(page).toHaveTitle("Next Steps");
  await page.goBack();
  await expect(page).toHaveURL((url) => url.pathname === "/");
  await expect(page).toHaveTitle(SITE_TITLE);
});

test("a video plays the clips of its embed rows and the file of its kit, and the page fetches no esbuild and no .ts source", async ({
  warmPage: page,
}) => {
  await fakeNarrator(page, clickBrowser);
  const read: { path: string; status: number }[] = [];
  page.on("response", (response) => {
    read.push({ path: new URL(response.url()).pathname, status: response.status() });
  });
  await page.goto("/");
  await expect(page.locator("main")).toHaveAttribute("data-playback", /^(paused|idle)$/);
  // The title card of examples/kit-logo/talk draws the logo file of its kit.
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
  expect(paths).toContain("/bundle.json");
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
    await fakeNarrator(page, idleNarrators);
    let documents = 0;
    page.on("request", (request) => {
      if (request.resourceType() === "document") documents += 1;
    });
    await page.goto("/");
    await expect(page.locator("nav ol button").first()).toBeVisible({ timeout: 60_000 });
    await expect.poll(() => page.evaluate(() => crossOriginIsolated), { timeout: 60_000 }).toBe(true);
    // `aula web` sends the headers (web.test.ts checks them): no service worker, and no load again.
    // isolation.spec.ts tests the service worker of a static host.
    expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)).toBe(0);
    expect(documents).toBe(1);
  });
});
