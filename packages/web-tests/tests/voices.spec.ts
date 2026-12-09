import type { Page } from "@playwright/test";

import { expect, test } from "../test.ts";
import { fakeNarrator } from "../narrator-swap.ts";
import { indicatorOnStage } from "../on-stage.ts";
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
  await expect(page.locator("main .player .voice-cancel")).toBeHidden();
});

/** The voice that speaks the video, as the build tag names it. */
const playingVoice = (page: Page) => page.locator(".build-tag .playing-voice");

/** Picks the voice `name` in the dialog of the voices. */
const pick = async (page: Page, name: string): Promise<void> => {
  await narrator(page);
  await voice(page, name).click();
};

test("the settings menu switches the voice at run time: a second Phonon voice, then aula-voice", async ({ page }) => {
  test.setTimeout(4 * 60_000);
  await page.goto("/voice-phonon/");
  const main = page.locator("main");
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

test("a pick whose download fails keeps the voice that played, and a toast says what failed", async ({ page }) => {
  test.setTimeout(60_000);
  const [, , , voiceFile] = VOICES["phonon/hugh"].files;
  await page.route(`**/aula-assets/${voiceFile?.path ?? ""}`, (route) => route.fulfill({ status: 404 }));
  await page.goto("/");
  await pick(page, "aula-voice (female)");
  await page.getByRole("button", { name: TITLE }).click();
  await expect(page.locator("main")).toHaveAttribute("data-build", "done", { timeout: 30_000 });
  await pick(page, "Hugh (male)");
  const toast = page.locator(".voice-toast");
  await expect(toast).toContainText(`The voice Hugh did not load: ${voiceFile?.path ?? ""}: HTTP 404`);
  await expect(playingVoice(page)).toHaveText("voice aula-voice");
  await narrator(page);
  await expect(voice(page, "aula-voice (female)")).toHaveAttribute("aria-current", "true");
});

test("a seek with a Phonon voice plays at the new place in seconds", async ({ page }) => {
  test.setTimeout(2 * 60_000);
  // examples/voice-phonon recommends phonon/maeve.
  await page.goto("/voice-phonon/");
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

/** A fake narrator: aula-voice gives each clock and each speech at once (silence), and a Phonon
 * voice never answers, so the new voice of a change has no clock. Playwright serializes it into
 * the page: it uses nothing from this module. */
function phononNeverAnswers(): void {
  window.aulaNarrator = (port) => {
    port.addEventListener(
      "message",
      ({
        data: { id, kind, words, voice: asked },
      }: MessageEvent<{ id: number; kind: string; words: string[]; voice: string }>) => {
        if (asked !== "aula-voice") return;
        const times = words.map((text, i) => ({ text, start: i * 0.3, end: i * 0.3 + 0.25 }));
        const samples = Math.round(24_000 * 0.3 * Math.max(1, words.length));
        if (kind === "time") {
          port.postMessage({ kind: "timing", id, samples, sampleRate: 24_000, words: times });
          return;
        }
        const sound = new Float32Array(samples);
        port.postMessage({ kind: "speech", id, samples: sound, sampleRate: 24_000, words: times }, [sound.buffer]);
      },
    );
    port.start();
  };
}

test("a change of voice while it plays: the picture stays, and the indicator on the stage says that the voice starts", async ({
  page,
}) => {
  test.setTimeout(2 * 60_000);
  await fakeNarrator(page, phononNeverAnswers);
  await page.goto("/");
  await page.getByRole("list", { name: "Videos" }).getByRole("button", { name: "Bank Funding and Solvency" }).click();
  // A click on the chosen video plays it.
  const main = page.locator("main");
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  const canvas = page.locator("main .player .stage canvas");
  await expect(canvas).toBeVisible();
  await pick(page, "Hugh (male)");
  await expect(playingVoice(page)).toHaveText("voice phonon/hugh", { timeout: 60_000 });
  // The new voice never answers: the player waits, it says why on the stage (the voice starts),
  // and the picture of the old voice stays.
  const busy = page.locator("main .player .busy");
  await expect(busy).toHaveText("Starting the voice Hugh…");
  await indicatorOnStage(page);
  await expect(canvas).toBeVisible();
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
      ({
        data: { id, kind, words, voice: asked },
      }: MessageEvent<{ id: number; kind: string; words: string[]; voice: string }>) => {
        window.askedVoices.push(asked);
        const times = words.map((text, i) => ({ text, start: i * 0.3, end: i * 0.3 + 0.25 }));
        const samples = Math.round(24_000 * 0.3 * Math.max(1, words.length));
        if (kind === "time") {
          port.postMessage({ kind: "timing", id, samples, sampleRate: 24_000, words: times });
          return;
        }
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

test("a reload keeps the picked voice: the page builds the video one time, with that voice", async ({ page }) => {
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
});

test("a reload keeps the captions: off, and their size", async ({ page }) => {
  await fakeNarrator(page, recordsVoices);
  await page.goto("/voice-phonon/");
  await captionSize(page, "Large");
  await page.getByRole("button", { name: "Captions" }).click();
  await page.reload();
  await expect(page.getByRole("button", { name: "Captions" })).toHaveAttribute("aria-pressed", "false");
  await captionsAre(page, "Off");
  await page.getByRole("button", { name: "Captions" }).click();
  await captionsAre(page, "On · Large");
  await expect(page.locator("main .player .caption")).toHaveAttribute("data-size", "large");
});

test("the settings hold for another video of the site", async ({ page }) => {
  await fakeNarrator(page, recordsVoices);
  await page.goto("/");
  await pick(page, "aula-voice (female)");
  await captionSize(page, "Small");
  await page.goto("/voice-phonon/");
  await expect(page.locator("main")).toHaveAttribute("data-build", "done", { timeout: 60_000 });
  await expect(playingVoice(page)).toHaveText("voice aula-voice");
  await narrator(page);
  await expect(voice(page, "aula-voice (female)")).toHaveAttribute("aria-current", "true");
  await page.keyboard.press("Escape");
  await captionsAre(page, "On · Small");
});

test("a setting set back to its default removes its key", async ({ page }) => {
  await fakeNarrator(page, recordsVoices);
  await page.goto("/");
  await pick(page, "aula-voice (female)");
  await captionSize(page, "Large");
  expect(await kept(page, NARRATOR_KEY)).not.toBeNull();
  expect(await kept(page, CAPTIONS_KEY)).not.toBeNull();
  await pick(page, "Use recommended (aula-voice)");
  await captionSize(page, "Medium");
  expect(await kept(page, NARRATOR_KEY)).toBeNull();
  expect(await kept(page, CAPTIONS_KEY)).toBeNull();
});

test("a kept value that does not parse here: the setting is its default, and its key stays", async ({ page }) => {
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
  await captionsAre(page, "On · Medium");
  await expect(page.locator(".voice-toast")).toHaveText("");
  expect(await kept(page, NARRATOR_KEY)).toBe(newer);
  expect(await kept(page, CAPTIONS_KEY)).toBe(huge);
});

test("a kept voice that this player does not know: a toast says so, the video plays its recommended voice, and the key goes", async ({
  page,
}) => {
  await fakeNarrator(page, recordsVoices);
  await page.goto("/voice-phonon/");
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
