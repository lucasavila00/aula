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

test("the settings menu switches the voice at run time: a Phonon voice, then aula-voice", async ({ page }) => {
  test.setTimeout(5 * 60_000);
  await page.goto("/?video=voice-phonon");
  const main = page.locator("main");
  const tag = page.locator(".build-tag");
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
  await groups.nth(1).getByRole("menuitemradio", { name: "Force phonon/maeve" }).click();
  await expect(tag).toContainText("voice phonon/maeve");
  await expect(main).toHaveAttribute("data-build", "done", { timeout: 4 * 60_000 });
  await settings.click();
  await page.getByRole("menuitemradio", { name: "Force aula-voice" }).click();
  await expect(tag).toContainText("voice aula-voice");
  await expect(main).toHaveAttribute("data-build", "done", { timeout: 2 * 60_000 });
});
