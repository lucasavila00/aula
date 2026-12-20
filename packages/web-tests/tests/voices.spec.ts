import type { Page } from "@playwright/test";

import { expect, test } from "@playwright/test";
import { press } from "../controls.ts";
import { catalogLanguage } from "aula-engine";
import { CATALOG } from "../hosts.ts";

// The one test that downloads a Phonon voice (#1049), on the isolated page of `aula web` in fixtures,
// with the real narrators: fixtures/voice-phonon recommends phonon/maeve. The rules of the voice
// setting, the dialog, the toasts and the kept settings have tests with no browser (src/ui/ of
// aula-player), and the reuse of the runtime and of the model in a worker has its own test
// (dev-scripts/phonon.test.ts).

/** The voice that speaks the video, as the build tag names it. */
const playingVoice = (page: Page) => page.locator(".build-tag .playing-voice");

/** Picks the voice `name` in the dialog of the voices, from the Narrator row of the settings menu. */
const pick = async (page: Page, name: string): Promise<void> => {
  await press(page.getByRole("button", { name: "Settings" }));
  await page.getByRole("menuitem", { name: /^Narrator/ }).click();
  const dialog = page.getByRole("dialog", { name: "Narrator" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name, exact: true }).click();
  await expect(dialog).toBeHidden();
};

test("the recommended Phonon voice downloads, plays and seeks; a pick of a second Phonon voice builds on the same workers", async ({
  page,
}) => {
  test.setTimeout(5 * 60_000);
  await page.goto("/voice-phonon/");
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true);
  const main = page.locator("main");
  await test.step("the page downloads Maeve, starts her model in the workers of the pool, and builds", async () => {
    await expect(main).toHaveAttribute("data-build", "done", { timeout: 4 * 60_000 });
    await expect(playingVoice(page)).toHaveText("voice phonon/maeve");
    await expect(page.locator("main .player .voice-cancel")).toBeHidden();
  });
  await test.step("a seek with a Phonon voice plays at the new place in seconds", async () => {
    await page.getByRole("button", { name: "Play" }).first().click();
    await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
    // The middle of the cue of the last chapter.
    const seek = page.getByRole("slider", { name: "Seek" });
    const target = Number(await seek.getAttribute("max")) * 0.7;
    await seek.fill(String(target));
    await expect.poll(async () => Number(await seek.inputValue()), { timeout: 30_000 }).toBeGreaterThan(target + 0.5);
    // The poll above is the time to play: 30 seconds at most from the seek.
    await expect(main).toHaveAttribute("data-playback", "playing");
    await press(page.locator("main .play"));
    await expect(main).toHaveAttribute("data-playback", "paused");
  });
  await test.step("the Narrator row always shows on an isolated page, with each voice of the table (#1315)", async () => {
    await press(page.getByRole("button", { name: "Settings" }));
    const row = page.getByRole("menuitem", { name: /^Narrator/ });
    await expect(row).toBeVisible();
    await row.click();
    const dialog = page.getByRole("dialog", { name: "Narrator" });
    await expect(dialog).toBeVisible();
    // "Use recommended", then each voice of the table that speaks English (#1438): the English
    // aula voice and the English Phonon voices, but not the voices of other languages nor the
    // voice of aula-cloud: this page is not of aula-cloud.
    const english = catalogLanguage(CATALOG, "en").locales;
    await expect(dialog.locator(".voices-list button")).toHaveCount(
      CATALOG.voices.filter((voice) => voice.provider !== "cloud" && english.includes(voice.locale)).length + 1,
    );
    await dialog.getByRole("button", { name: "Close" }).click();
    await expect(dialog).toBeHidden();
  });
  await test.step("a pick of Hugh downloads his voice file; the workers keep the runtime and the model, and the build ends in 2 minutes", async () => {
    await pick(page, "Hugh (male)");
    await expect(playingVoice(page)).toHaveText("voice phonon/hugh");
    await expect(main).toHaveAttribute("data-build", "done", { timeout: 2 * 60_000 });
    await page.getByRole("button", { name: "Play" }).first().click();
    await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 30_000 });
  });
  await expect(page.getByRole("alert")).toBeHidden();
});
