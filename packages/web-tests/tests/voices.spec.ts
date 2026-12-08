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
  const voice = page.locator("select.voice");
  await expect(voice).toHaveValue("");
  await page.getByRole("button", { name: TITLE }).click();
  const load = page.locator(".voice-load");
  await expect(load).toBeVisible({ timeout: 60_000 });
  await expect(load).toContainText("Loading the voice phonon/maeve");
  await load.getByRole("button", { name: "Cancel" }).click();
  await expect(load).toBeHidden();
  await expect(voice).toHaveValue("aula-voice");
  await expect(page.locator(".build-tag")).toContainText("voice aula-voice");
  await expect(page.locator("main")).toHaveAttribute("data-build", "done", { timeout: 2 * 60_000 });
  // A reload goes back to "Use recommended".
  await page.reload();
  await expect(page.locator("select.voice")).toHaveValue("");
});

test("with Force aula-voice, the page asks for no Phonon file", async ({ page }) => {
  test.setTimeout(5 * 60_000);
  const asked: string[] = [];
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (PHONON_FILES.has(pathname)) asked.push(pathname);
  });
  await page.goto("/");
  await page.locator("select.voice").selectOption("aula-voice");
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
