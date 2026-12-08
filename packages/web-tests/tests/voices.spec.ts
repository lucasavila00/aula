import type { Page } from "@playwright/test";

import { expect, test } from "../test.ts";
import { VOICES } from "../../aula-narration/src/voices.ts";

// The player's voice setting (#934, #987: the dialog of the voices), on the isolated page of `aula web examples`, with the real
// narrators: examples/voice-phonon recommends phonon/maeve.

const TITLE = "Another Voice";
/** The paths of the files of the Phonon voice on the server. */
const PHONON_FILES = new Set(VOICES["phonon/maeve"].files.map((file) => `/aula-assets/${file.path}`));

/** Opens the dialog of the voices from the Narrator row of the settings menu, with clicks. */
const narrator = async (page: Page): Promise<void> => {
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("menuitem", { name: /^Narrator/ }).click();
  await expect(page.getByRole("dialog", { name: "Narrator" })).toBeVisible();
};

/** The row of a voice in the dialog of the voices. */
const voice = (page: Page, name: string) =>
  page.getByRole("dialog", { name: "Narrator" }).getByRole("button", { name, exact: true });

test("the page loads the recommended Phonon voice with an indicator, and Cancel plays the video with aula-voice", async ({
  page,
}) => {
  test.setTimeout(5 * 60_000);
  await page.goto("/");
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true);
  await page.getByRole("button", { name: TITLE }).click();
  const load = page.locator(".voice-load");
  await expect(load).toBeVisible({ timeout: 60_000 });
  await expect(load).toContainText("Loading the voice phonon/maeve");
  await load.getByRole("button", { name: "Cancel" }).click();
  await expect(load).toBeHidden();
  await narrator(page);
  await expect(voice(page, "aula-voice (female)")).toHaveAttribute("aria-current", "true");
  await page.keyboard.press("Escape");
  await expect(page.locator(".build-tag")).toContainText("voice aula-voice");
  await expect(page.locator("main")).toHaveAttribute("data-build", "done", { timeout: 2 * 60_000 });
  // A reload goes back to "Use recommended".
  await page.reload();
  await narrator(page);
  await expect(voice(page, "Use recommended (Maeve)")).toHaveAttribute("aria-current", "true");
});

test("with aula-voice picked, the page asks for no Phonon file", async ({ page }) => {
  test.setTimeout(5 * 60_000);
  const asked: string[] = [];
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (PHONON_FILES.has(pathname)) asked.push(pathname);
  });
  await page.goto("/");
  await narrator(page);
  await voice(page, "aula-voice (female)").click();
  await page.getByRole("button", { name: TITLE }).click();
  await expect(page.locator("main")).toHaveAttribute("data-build", "done", { timeout: 2 * 60_000 });
  await expect(page.locator(".build-tag")).toContainText("voice aula-voice");
  expect(asked).toEqual([]);
});

test("the page plays the recommended Phonon voice", async ({ page }) => {
  test.setTimeout(5 * 60_000);
  await page.goto("/");
  await page.getByRole("button", { name: TITLE }).click();
  await expect(page.locator("main")).toHaveAttribute("data-build", "done", { timeout: 4 * 60_000 });
  await expect(page.locator(".build-tag")).toContainText("voice phonon/maeve");
  await expect(page.locator(".voice-load")).toBeHidden();
});

test("the settings menu switches the voice at run time: a Phonon voice, then aula-voice", async ({ page }) => {
  test.setTimeout(5 * 60_000);
  await page.goto("/?video=voice-phonon");
  const main = page.locator("main");
  const tag = page.locator(".build-tag");
  const settings = page.getByRole("button", { name: "Settings" });
  // The keyboard: the menu button opens the menu on the Narrator row, which shows the voice; Enter
  // opens the dialog of the voices on the voice of the setting; Escape closes it, and the focus
  // goes back to the settings button.
  await settings.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menu", { name: "Settings" })).toBeVisible();
  const row = page.getByRole("menuitem", { name: /^Narrator/ });
  await expect(row).toBeFocused();
  await expect(row).toContainText("Maeve (recommended)");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Narrator" })).toBeVisible();
  await expect(page.getByRole("menu", { name: "Settings" })).toBeHidden();
  await expect(voice(page, "Use recommended (Maeve)")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Narrator" })).toBeHidden();
  await expect(settings).toBeFocused();
  // The groups: British English with aula-voice first, then American English. Each voice shows
  // its name, its gender and its description.
  await narrator(page);
  const groups = page.getByRole("dialog", { name: "Narrator" }).getByRole("region");
  await expect(groups.nth(0)).toHaveAccessibleName("British English");
  await expect(groups.nth(1)).toHaveAccessibleName("American English");
  await expect(groups.nth(0).getByRole("button").first()).toHaveAccessibleName("aula-voice (female)");
  await expect(voice(page, "Maeve (female)")).toHaveAccessibleDescription(/^A sparky, attentive British English/);
  await voice(page, "Maeve (female)").click();
  await expect(page.getByRole("dialog", { name: "Narrator" })).toBeHidden();
  await expect(settings).toBeFocused();
  await expect(tag).toContainText("voice phonon/maeve");
  await expect(main).toHaveAttribute("data-build", "done", { timeout: 4 * 60_000 });
  await narrator(page);
  await voice(page, "aula-voice (female)").click();
  await expect(tag).toContainText("voice aula-voice");
  await expect(main).toHaveAttribute("data-build", "done", { timeout: 2 * 60_000 });
});
