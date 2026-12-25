import { expect, type Page, test } from "@playwright/test";
import { fastNarrators } from "../fast-narrator.ts";
import { fakeNarrator } from "../narrator-swap.ts";
import { expectPlayingVoice, press, twiceSpeed } from "../controls.ts";
import { plays } from "../host-page.ts";
import { siteServer } from "../site-server.ts";
import { FIXTURES_SITE } from "../sites.ts";

// A site that `aula build` made of fixtures/ (see sites.ts), served as static files, with the real
// narrator: the weight file comes from the site's copy (`--copy-cdn`).

test.describe.configure({ mode: "serial" });

test("one click plays a video to its end with the real narrator", async ({ page }) => {
  await page.goto("/");
  // A short fixture video (fixtures/short): the test plays it in real time. One click on its card
  // of the landing page plays it to its end.
  await page.locator('.landing .card[data-id="short-dot"]').click();
  await expect(page.locator("main")).toHaveAttribute("data-playback", "playing", { timeout: 3 * 60_000 });
  await twiceSpeed(page);
  await expect(page.locator("main")).toHaveAttribute("data-playback", "ended", { timeout: 3 * 60_000 });
  await expect(page.getByRole("alert")).toBeHidden();
});

/** The requests of `page` for a file of another origin than `site`. */
function otherOrigins(page: Page, site: string): string[] {
  const others: string[] = [];
  page.context().on("request", (request) => {
    const url = new URL(request.url());
    // A `data:` URL loads nothing. A `blob:` URL has the origin of the page that made it.
    if (url.protocol !== "data:" && url.origin !== new URL(site).origin) others.push(request.url());
  });
  return others;
}

test("videos with an embed clip, an m.Image and a voice of the speech server play with files of the site only, and a page whose browser speaks has the voice of its language and no choice of a narrator", async ({
  page,
  baseURL,
}) => {
  await fakeNarrator(page, fastNarrators, 20);
  const others = otherOrigins(page, baseURL ?? "");
  for (const video of ["embed-clip", "image-scene", "server-voice"]) {
    await page.goto(`/${video}/`);
    await plays(page);
  }
  // fixtures/server-voice names phonon/maeve.
  await expectPlayingVoice(page, "voice George");
  await press(page.getByRole("button", { name: "Settings" }));
  await expect(page.getByRole("menuitem", { name: /^Speed/ })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: /^Narrator/ })).toBeHidden();
  expect(others).toEqual([]);
});

test("a video plays with the real narrator in a frame of a page of another origin, on a host with no special headers", async ({
  page,
  baseURL,
}) => {
  const site = new URL("short-dot/", baseURL);
  // A real local server, not `page.route`: Chromium blocks a frame of a local address in a page that does
  // not come from a local address.
  await using parent = await siteServer(FIXTURES_SITE, (_path, response) => {
    response.writeHead(200, { "Content-Type": "text/html" });
    response.end(
      `<!DOCTYPE html><iframe src="${site.href}" allow="autoplay" style="width:1200px;height:700px"></iframe>`,
    );
    return true;
  });
  await page.goto(parent.url);
  await plays(page.frameLocator("iframe"));
});

test("a video with no formula plays with no MathJax", async ({ page }) => {
  await fakeNarrator(page, fastNarrators, 20);
  const requests: string[] = [];
  page.on("request", (request) => {
    requests.push(new URL(request.url()).pathname);
  });
  // No video of its playlist has a formula, in a chapter or in a thumbnail.
  await page.goto("/counter/");
  await press(page.locator("main button.play"));
  await expect(page.locator("main")).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  await twiceSpeed(page);
  await expect(page.locator("main")).toHaveAttribute("data-playback", "ended", { timeout: 120_000 });
  await expect(page.getByRole("alert")).toBeHidden();
  expect(requests.filter((p) => /tex-mathjax/i.test(p))).toEqual([]);
});

test("a video with m.MathTex loads MathJax and plays to its end", async ({ page }) => {
  await fakeNarrator(page, fastNarrators, 20);
  const requests: string[] = [];
  page.on("request", (request) => {
    requests.push(new URL(request.url()).pathname);
  });
  // A short fixture video with one m.MathTex (fixtures/short): the test plays it in real time.
  await page.goto("/short-formula/");
  await expect(page.locator(".video-title")).toHaveText("Short Formula");
  await press(page.locator("main button.play"));
  await expect(page.locator("main")).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  await twiceSpeed(page);
  await expect(page.locator("main")).toHaveAttribute("data-playback", "ended", { timeout: 120_000 });
  await expect(page.getByRole("alert")).toBeHidden();
  await expect(page.locator(".stage > canvas[data-index]")).toBeAttached();
  expect(requests.some((p) => /tex-mathjax/i.test(p))).toBe(true);
});
