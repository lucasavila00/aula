import type { Page } from "@playwright/test";

import { expect, test } from "../test.ts";
import { fakeNarrator } from "../narrator-swap.ts";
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

// The browser keeps the player's settings (#1024): `localStorage`, one key for each setting.

/** The keys of the settings in `localStorage`. */
const NARRATOR_KEY = "aula.narrator";
const CAPTIONS_KEY = "aula.captions";

declare global {
  interface Window {
    /** The voice of each request of the build to the fake narrator. */
    askedVoices: string[];
  }
}

/** A fake narrator: it answers each request at once (silence), whatever the voice, and records
 * the voice of each request in `window.askedVoices`. Playwright serializes it into the page: it
 * uses nothing from this module. */
function recordsVoices(): void {
  window.askedVoices = [];
  window.aulaNarrator = (port) => {
    port.addEventListener(
      "message",
      ({ data: { id, words, voice: asked } }: MessageEvent<{ id: number; words: string[]; voice: string }>) => {
        window.askedVoices.push(asked);
        const times = words.map((text, i) => ({ text, start: i * 0.3, end: i * 0.3 + 0.25 }));
        const samples = Math.round(24_000 * 0.3 * Math.max(1, words.length));
        const sound = new Float32Array(samples);
        port.postMessage({ kind: "speech", id, samples: sound, sampleRate: 24_000, words: times }, [sound.buffer]);
      },
    );
    port.start();
  };
}

/** The kept text of the setting `key`: null when there is none. */
const kept = (page: Page, key: string) => page.evaluate((name) => localStorage.getItem(name), key);

/** Sets the size of the captions to `size` in the settings menu, with clicks. */
const captionSize = async (page: Page, size: string): Promise<void> => {
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("menuitem", { name: /^Captions/ }).click();
  await page.getByRole("menuitemradio", { name: size }).click();
  await page.keyboard.press("Escape");
};

/** Expects the captions setting of the menu: "On · Large" or "Off". */
const captionsAre = async (page: Page, value: string): Promise<void> => {
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByRole("menuitem", { name: /^Captions/ })).toContainText(value);
  await page.keyboard.press("Escape");
};

/** The banner of a picked voice that is not the voice that the video recommends (#1038). */
const banner = (page: Page) => page.locator("main .player .recommend");

/** Expects the banner with the names of the recommended voice and of the picked voice, and its two
 * buttons. It does not take the focus. */
const bannerNames = async (page: Page, recommended: string, picked: string): Promise<void> => {
  await expect(banner(page)).toBeVisible({ timeout: 60_000 });
  await expect(banner(page)).toHaveRole("status");
  await expect(banner(page).locator("p")).toHaveText(`This video recommends ${recommended}. You hear ${picked}.`);
  await expect(banner(page).getByRole("button", { name: `Use ${recommended}` })).toBeVisible();
  await expect(banner(page).getByRole("button", { name: `Keep ${picked}` })).toBeVisible();
  expect(await banner(page).evaluate((element) => element.contains(document.activeElement))).toBe(false);
};

/** Keeps the narrator setting `text` in `localStorage`, and opens `path`. */
const keepNarrator = async (page: Page, text: string, path: string): Promise<void> => {
  await page.evaluate(([key, value]) => localStorage.setItem(key ?? "", value ?? ""), [NARRATOR_KEY, text]);
  await page.goto(path);
};

// One page for the checks of a reload (#1035).
test("a reload keeps the picked voice: the page builds the video one time, with that voice; a reload keeps the captions", async ({
  page,
}) => {
  test.setTimeout(2 * 60_000);
  await fakeNarrator(page, recordsVoices);
  // examples/voice-phonon recommends phonon/maeve.
  await page.goto("/voice-phonon/");
  await pick(page, "aula-voice (female)");
  expect(JSON.parse((await kept(page, NARRATOR_KEY)) ?? "null")).toEqual({
    _tag: "picked",
    engine: "aula",
    language: "en-gb",
    voice: "aula",
  });
  await page.reload();
  await expect(page.locator("main")).toHaveAttribute("data-build", "done", { timeout: 60_000 });
  await expect(playingVoice(page)).toHaveText("voice aula-voice");
  // One build: the build asked for no voice but the kept one.
  const asked = await page.evaluate(() => window.askedVoices);
  expect(asked.length).toBeGreaterThan(0);
  expect(new Set(asked)).toEqual(new Set(["aula-voice"]));
  await narrator(page);
  await expect(voice(page, "aula-voice (female)")).toHaveAttribute("aria-current", "true");
  await page.keyboard.press("Escape");
  await test.step("a reload keeps the captions: off, and their size", async () => {
    await captionSize(page, "Large");
    await page.getByRole("button", { name: "Captions" }).click();
    await page.reload();
    await expect(page.getByRole("button", { name: "Captions" })).toHaveAttribute("aria-pressed", "false");
    await captionsAre(page, "Off");
    await page.getByRole("button", { name: "Captions" }).click();
    await captionsAre(page, "On · Large");
    await expect(page.locator("main .player .caption")).toHaveAttribute("data-size", "large");
  });
  const pickedText = await kept(page, NARRATOR_KEY);
  await test.step("a banner names the recommended voice and the picked voice; Keep hides it until a reload", async () => {
    await bannerNames(page, "Maeve", "aula-voice");
    await banner(page).getByRole("button", { name: "Keep aula-voice" }).click();
    await expect(banner(page)).toBeHidden();
    expect(await kept(page, NARRATOR_KEY)).toBe(pickedText);
    await expect(playingVoice(page)).toHaveText("voice aula-voice");
    await page.reload();
    await bannerNames(page, "Maeve", "aula-voice");
  });
  await test.step("Use sets Use recommended, and the video plays with the recommended voice; the next video has no banner", async () => {
    // A kept Phonon pick, and a video of the series that recommends aula-voice.
    await keepNarrator(page, '{"_tag":"picked","engine":"phonon","language":"en-gb","voice":"hugh"}', "/start-here/");
    await bannerNames(page, "aula-voice", "Hugh");
    await expect(playingVoice(page)).toHaveText("voice phonon/hugh");
    await banner(page).getByRole("button", { name: "Use aula-voice" }).click();
    await expect(banner(page)).toBeHidden();
    expect(await kept(page, NARRATOR_KEY)).toBeNull();
    await expect(playingVoice(page)).toHaveText("voice aula-voice");
    await expect(page.locator("main")).toHaveAttribute("data-build", "done", { timeout: 60_000 });
    await page.getByRole("button", { name: "Next Steps" }).click();
    await expect(page).toHaveURL(/\/next-steps\/$/);
    await expect(page.locator("main")).toHaveAttribute("data-build", "done", { timeout: 60_000 });
    await expect(banner(page)).toBeHidden();
  });
  await test.step("no banner when the picked voice is the recommended voice", async () => {
    await keepNarrator(
      page,
      '{"_tag":"picked","engine":"phonon","language":"en-gb","voice":"maeve"}',
      "/voice-phonon/",
    );
    await expect(page.locator("main")).toHaveAttribute("data-build", "done", { timeout: 60_000 });
    await expect(playingVoice(page)).toHaveText("voice phonon/maeve");
    await expect(banner(page)).toBeHidden();
  });
});

// One page for the checks of the keys of the settings (#1035).
test("the settings hold for another video of the site; a setting set back to its default removes its key", async ({
  page,
}) => {
  await fakeNarrator(page, recordsVoices);
  await page.goto("/");
  await pick(page, "aula-voice (female)");
  await captionSize(page, "Small");
  expect(await kept(page, NARRATOR_KEY)).not.toBeNull();
  expect(await kept(page, CAPTIONS_KEY)).not.toBeNull();
  await page.goto("/voice-phonon/");
  await expect(page.locator("main")).toHaveAttribute("data-build", "done", { timeout: 60_000 });
  await expect(playingVoice(page)).toHaveText("voice aula-voice");
  await narrator(page);
  await expect(voice(page, "aula-voice (female)")).toHaveAttribute("aria-current", "true");
  await page.keyboard.press("Escape");
  await captionsAre(page, "On · Small");
  await test.step("a setting set back to its default removes its key", async () => {
    // The list page: its voice is aula-voice, so "Use recommended" loads no Phonon voice.
    await page.goto("/");
    await pick(page, "Use recommended (aula-voice)");
    await captionSize(page, "Medium");
    expect(await kept(page, NARRATOR_KEY)).toBeNull();
    expect(await kept(page, CAPTIONS_KEY)).toBeNull();
  });
});

// One page for the kept values that this player cannot use (#1035).
test("a kept value that does not parse here: the setting is its default, and its key stays; a kept voice that this player does not know: a toast says so, and the key goes", async ({
  page,
}) => {
  await fakeNarrator(page, recordsVoices);
  await page.goto("/voice-phonon/");
  /** A narrator of a newer version, and captions with an unknown size. */
  const newer = '{"_tag":"mixed","voices":["hugh"]}';
  const huge = '{"on":false,"size":"huge"}';
  await page.evaluate(
    ([narratorKey, captionsKey, narratorText, captionsText]) => {
      localStorage.setItem(narratorKey ?? "", narratorText ?? "");
      localStorage.setItem(captionsKey ?? "", captionsText ?? "");
    },
    [NARRATOR_KEY, CAPTIONS_KEY, newer, huge],
  );
  await page.reload();
  await expect(page.locator("main")).toHaveAttribute("data-build", "done", { timeout: 60_000 });
  await expect(playingVoice(page)).toHaveText("voice phonon/maeve");
  // The setting is "Use recommended": no banner.
  await expect(banner(page)).toBeHidden();
  await captionsAre(page, "On · Medium");
  await expect(page.locator(".voice-toast")).toHaveText("");
  expect(await kept(page, NARRATOR_KEY)).toBe(newer);
  expect(await kept(page, CAPTIONS_KEY)).toBe(huge);
  await test.step("a kept voice that this player does not know: a toast says so, the video plays its recommended voice, and the key goes", async () => {
    await page.evaluate(
      (key) => localStorage.setItem(key, '{"_tag":"picked","engine":"phonon","language":"en-gb","voice":"nobody"}'),
      NARRATOR_KEY,
    );
    await page.reload();
    await expect(page.locator(".voice-toast")).toHaveText(
      "The voice nobody is not available here. The video uses its recommended voice.",
    );
    expect(await kept(page, NARRATOR_KEY)).toBeNull();
    await expect(page.locator("main")).toHaveAttribute("data-build", "done", { timeout: 60_000 });
    await expect(playingVoice(page)).toHaveText("voice phonon/maeve");
    await narrator(page);
    await expect(voice(page, "Use recommended (Maeve)")).toHaveAttribute("aria-current", "true");
  });
});
