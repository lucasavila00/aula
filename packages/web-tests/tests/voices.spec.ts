import type { Page } from "@playwright/test";

import { expect, test } from "../test.ts";
import { VOICES } from "../../aula-narration/src/voices.ts";

// The player's voice setting (#934), on the isolated page of `aula web examples`, with the real
// narrators: examples/voice-phonon recommends phonon/maeve.

const TITLE = "Another Voice";
/** The paths of the files of the Phonon voice on the server. */
const PHONON_FILES = new Set(VOICES["phonon/maeve"].files.map((file) => `/aula-assets/${file.path}`));

test("the page loads the recommended Phonon voice with an indicator, and Cancel plays the video with aula-voice", async ({
  page,
}) => {
  test.setTimeout(5 * 60_000);
  await page.goto("/");
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true);
  await page.getByRole("button", { name: TITLE }).click();
  // The player waits for the voice: the loading indicator says it, with "Cancel".
  const busy = page.locator("main .player .busy");
  await expect(busy).toHaveText(/^Loading the voice phonon\/maeve… \d+%$/, { timeout: 60_000 });
  const cancel = page.locator("main .player .waits").getByRole("button", { name: "Cancel" });
  await cancel.click();
  await expect(cancel).toBeHidden();
  await expect(busy).not.toHaveText(/^Loading the voice/);
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByRole("menuitemradio", { name: "Force aula-voice" })).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Escape");
  await expect(page.locator(".build-tag")).toContainText("voice aula-voice");
  await expect(page.locator("main")).toHaveAttribute("data-build", "done", { timeout: 2 * 60_000 });
  // A reload goes back to "Use recommended".
  await page.reload();
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByRole("menuitemradio", { name: /^Narrator: Use recommended/ })).toHaveAttribute(
    "aria-checked",
    "true",
  );
});

test("with Force aula-voice, the page asks for no Phonon file", async ({ page }) => {
  test.setTimeout(5 * 60_000);
  const asked: string[] = [];
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (PHONON_FILES.has(pathname)) asked.push(pathname);
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("menuitemradio", { name: "Force aula-voice" }).click();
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
  await expect(page.locator("main .player .voice-cancel")).toBeHidden();
});

/** The voice that speaks the video, as the build tag names it. */
const playingVoice = (page: Page) => page.locator(".build-tag .playing-voice");

/** Picks `name` in the settings menu. */
const pick = async (page: Page, name: string): Promise<void> => {
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("menuitemradio", { name }).click();
};

test("the settings menu switches the voice at run time: a second Phonon voice, then aula-voice", async ({ page }) => {
  test.setTimeout(4 * 60_000);
  await page.goto("/?video=voice-phonon");
  const main = page.locator("main");
  const settings = page.getByRole("button", { name: "Settings" });
  // The keyboard: the menu button opens the menu, Escape closes it, and the focus comes back.
  await settings.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menu", { name: "Narrator" })).toBeVisible();
  await expect(page.getByRole("menuitemradio", { name: "Narrator: Use recommended (phonon/maeve)" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu", { name: "Narrator" })).toBeHidden();
  await expect(settings).toBeFocused();
  // The groups of the models: aula-voice first, then Phonon 31M with its voices.
  await settings.click();
  const groups = page.getByRole("menu", { name: "Narrator" }).getByRole("group");
  await expect(groups.first()).toHaveAccessibleName("aula-voice");
  await expect(groups.nth(1)).toHaveAccessibleName("Phonon 31M");
  await page.keyboard.press("Escape");
  await expect(playingVoice(page)).toHaveText("voice phonon/maeve");
  await expect(main).toHaveAttribute("data-build", "done", { timeout: 2 * 60_000 });
  // A second Phonon voice in the same session: its worker keeps the runtime and the model.
  await pick(page, "Force phonon/hugh");
  await expect(playingVoice(page)).toHaveText("voice phonon/hugh");
  await expect(main).toHaveAttribute("data-build", "done", { timeout: 2 * 60_000 });
  await pick(page, "Force aula-voice");
  await expect(playingVoice(page)).toHaveText("voice aula-voice");
  await expect(main).toHaveAttribute("data-build", "done", { timeout: 30_000 });
  await expect(page.getByRole("alert")).toBeHidden();
});

test("with ?voice= in the URL, a pick in the menu still changes the voice", async ({ page }) => {
  test.setTimeout(2 * 60_000);
  await page.goto("/?video=voice-phonon&voice=phonon/maeve");
  await expect(playingVoice(page)).toHaveText("voice phonon/maeve");
  await pick(page, "Force aula-voice");
  await expect(playingVoice(page)).toHaveText("voice aula-voice");
  await expect(page.locator("main")).toHaveAttribute("data-build", "done", { timeout: 60_000 });
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByRole("menuitemradio", { name: "Force aula-voice" })).toHaveAttribute("aria-checked", "true");
});

test("a pick whose download fails keeps the voice that played, and a toast says what failed", async ({ page }) => {
  test.setTimeout(60_000);
  const [, , , voiceFile] = VOICES["phonon/hugh"].files;
  await page.route(`**/aula-assets/${voiceFile?.path ?? ""}`, (route) => route.fulfill({ status: 404 }));
  await page.goto("/?video=voice-phonon&voice=aula-voice");
  await expect(page.locator("main")).toHaveAttribute("data-build", "done", { timeout: 30_000 });
  await pick(page, "Force phonon/hugh");
  const toast = page.locator(".voice-toast");
  await expect(toast).toContainText(`The voice phonon/hugh did not load: ${voiceFile?.path ?? ""}: HTTP 404`);
  await expect(playingVoice(page)).toHaveText("voice aula-voice");
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByRole("menuitemradio", { name: "Force aula-voice" })).toHaveAttribute("aria-checked", "true");
});

test("a seek with a Phonon voice plays at the new place in seconds", async ({ page }) => {
  test.setTimeout(2 * 60_000);
  await page.goto("/?video=voice-phonon&voice=phonon/maeve");
  const main = page.locator("main");
  await page.getByRole("button", { name: "Play" }).first().click();
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  // The middle of the cue of the last chapter.
  const seek = page.getByRole("slider", { name: "Seek" });
  const target = Number(await seek.getAttribute("max")) * 0.7;
  await seek.fill(String(target));
  await expect.poll(async () => Number(await seek.inputValue()), { timeout: 30_000 }).toBeGreaterThan(target + 0.5);
  // The poll above is the time to play: 30 seconds at most from the seek.
  await expect(main).toHaveAttribute("data-playback", "playing");
});
