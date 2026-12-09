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
  // The player waits for the voice: the loading indicator says it, with "Cancel".
  const busy = page.locator("main .player .busy");
  await expect(busy).toHaveText(/^(Loading the voice Maeve… \d+%|Starting the voice Maeve…)$/, { timeout: 60_000 });
  const cancel = page.locator("main .player .waits").getByRole("button", { name: "Cancel" });
  await cancel.click();
  await expect(cancel).toBeHidden();
  await expect(busy).not.toHaveText(/^Loading the voice/);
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

/** The voice that speaks the video, as the build tag names it. */
const playingVoice = (page: Page) => page.locator(".build-tag .playing-voice");

/** Picks the voice `name` in the dialog of the voices. */
const pick = async (page: Page, name: string): Promise<void> => {
  await narrator(page);
  await voice(page, name).click();
};

// One start of the model of Maeve for the checks of the recommended Phonon voice: it builds and
// plays, a seek plays at the new place, and the settings menu switches the voice (#1035).
test("the settings menu switches the voice at run time: a second Phonon voice, then aula-voice", async ({ page }) => {
  test.setTimeout(5 * 60_000);
  // examples/voice-phonon recommends phonon/maeve.
  await page.goto("/voice-phonon/");
  const main = page.locator("main");
  await test.step("the page plays the recommended Phonon voice", async () => {
    await expect(main).toHaveAttribute("data-build", "done", { timeout: 4 * 60_000 });
    await expect(page.locator(".build-tag")).toContainText("voice phonon/maeve");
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
    // The steps after this one start from a paused video, as their test did.
    await page.locator("main .play").click();
    await expect(main).toHaveAttribute("data-playback", "paused");
  });
  const settings = page.getByRole("button", { name: "Settings" });
  // The keyboard: the menu button opens the menu on the Narrator row, which shows the voice; Enter
  // opens the dialog of the voices on the voice of the setting; Escape closes it, and the focus
  // goes back to the settings button.
  await settings.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menu", { name: "Settings" })).toBeVisible();
  const row = page.getByRole("menuitem", { name: /^Narrator/ });
  await expect(row).toBeFocused();
  await expect(row).toHaveAccessibleName("Narrator: Auto · Maeve");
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
  await expect(playingVoice(page)).toHaveText("voice phonon/maeve");
  await expect(main).toHaveAttribute("data-build", "done", { timeout: 2 * 60_000 });
  // A second Phonon voice in the same session: its worker keeps the runtime and the model.
  await pick(page, "Hugh (male)");
  await expect(playingVoice(page)).toHaveText("voice phonon/hugh");
  await expect(main).toHaveAttribute("data-build", "done", { timeout: 2 * 60_000 });
  await pick(page, "aula-voice (female)");
  await expect(playingVoice(page)).toHaveText("voice aula-voice");
  await expect(main).toHaveAttribute("data-build", "done", { timeout: 30_000 });
  await expect(page.getByRole("alert")).toBeHidden();
});

// The pick of aula-voice before the video is also the check that the page asks for no file of the
// Phonon voice that the project recommends (#1035).
test("a pick whose download fails keeps the voice that played, and a toast says what failed", async ({ page }) => {
  test.setTimeout(60_000);
  const [, , , voiceFile] = VOICES["phonon/hugh"].files;
  await page.route(`**/aula-assets/${voiceFile?.path ?? ""}`, (route) => route.fulfill({ status: 404 }));
  const asked: string[] = [];
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (PHONON_FILES.has(pathname)) asked.push(pathname);
  });
  await page.goto("/");
  await pick(page, "aula-voice (female)");
  await page.getByRole("button", { name: TITLE }).click();
  await expect(page.locator("main")).toHaveAttribute("data-build", "done", { timeout: 30_000 });
  await test.step("with aula-voice picked, the page asks for no Phonon file", async () => {
    await expect(page.locator(".build-tag")).toContainText("voice aula-voice");
    expect(asked).toEqual([]);
  });
  await pick(page, "Hugh (male)");
  const toast = page.locator(".voice-toast");
  await expect(toast).toContainText(`The voice Hugh did not load: ${voiceFile?.path ?? ""}: HTTP 404`);
  await expect(playingVoice(page)).toHaveText("voice aula-voice");
  await narrator(page);
  await expect(voice(page, "aula-voice (female)")).toHaveAttribute("aria-current", "true");
});
