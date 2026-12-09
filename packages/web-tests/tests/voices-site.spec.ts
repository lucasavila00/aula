import { expect, test } from "../test.ts";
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
  await page.getByRole("button", { name: "Another Voice" }).click();
  await expect(page.locator("main")).toHaveAttribute("data-build", "done", { timeout: 2 * 60_000 });
  await expect(page.locator(".build-tag")).toContainText("voice aula-voice");
  await expect(page.locator("select.voice")).toBeHidden();
  expect(phonon).toEqual([]);
});

test("a kept voice that the page cannot run: a toast says so, the video plays its recommended voice, and the key goes", async ({
  page,
}) => {
  await fakeNarrator(page, fastNarrators, 50);
  await page.goto("/");
  await page.evaluate(() =>
    localStorage.setItem("aula.narrator", '{"_tag":"picked","engine":"phonon","language":"en-gb","voice":"hugh"}'),
  );
  await page.reload();
  await expect(page.locator(".voice-toast")).toHaveText(
    "The voice Hugh is not available here. The video uses its recommended voice.",
  );
  expect(await page.evaluate(() => localStorage.getItem("aula.narrator"))).toBeNull();
  await page.getByRole("button", { name: "Another Voice" }).click();
  await expect(page.locator("main")).toHaveAttribute("data-build", "done", { timeout: 60_000 });
  await expect(page.locator(".build-tag")).toContainText("voice aula-voice");
  // A page that is not isolated has no Narrator row: its one voice is aula-voice.
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByRole("menuitem", { name: /^Narrator/ })).toBeHidden();
  await page.keyboard.press("Escape");
  await test.step("a picked voice, and a recommended voice that the page cannot run: no banner", async () => {
    await page.evaluate(() =>
      localStorage.setItem("aula.narrator", '{"_tag":"picked","engine":"aula","language":"en-gb","voice":"aula"}'),
    );
    await page.reload();
    await expect(page.locator("main")).toHaveAttribute("data-build", "done", { timeout: 60_000 });
    await expect(page.locator(".build-tag")).toContainText("voice aula-voice");
    expect(await page.evaluate(() => localStorage.getItem("aula.narrator"))).not.toBeNull();
    await expect(page.locator("main .player .recommend")).toBeHidden();
  });
});
