import { expect, test, videosTab } from "../test.ts";
import { fastNarrators } from "../fast-narrator.ts";
import { fakeNarrator } from "../narrator-swap.ts";

// The fallback of the voices (#934) on the site of the examples, with service workers blocked
// (playwright.config.ts): the page is not cross-origin isolated, so it runs only aula-voice. A
// project that recommends phonon/maeve plays with aula-voice, and the page asks for no Phonon file.
// A fake narrator speaks silence at once (fast-narrator.ts).

test("a page that is not isolated plays a project that recommends Phonon with aula-voice", async ({ page }) => {
  await fakeNarrator(page, fastNarrators, 50);
  const phonon: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/phonon/")) phonon.push(request.url());
  });
  await page.goto("/");
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(false);
  await videosTab(page);
  await page.getByRole("button", { name: "Another Voice" }).click();
  await expect(page.locator("main")).toHaveAttribute("data-build", "done", { timeout: 2 * 60_000 });
  await expect(page.locator(".build-tag")).toContainText("voice aula/aula");
  await expect(page.locator("select.voice")).toBeHidden();
  expect(phonon).toEqual([]);
});
