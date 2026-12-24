// A click on a control of the player, as a viewer with a mouse does it. During play the controls
// over the picture hide, and a hidden control takes no click (#1039): the viewer moves the mouse
// over the player first, which shows them.
import { expect, type FrameLocator, type Locator, type Page } from "@playwright/test";

/** Moves the mouse over the player of `target`'s page, then clicks `target`. `frame` is the
 * iframe of `target` when the player is in one (the app's video page): its stage is there. */
export async function press(target: Locator, frame?: FrameLocator | null | undefined): Promise<void> {
  await (frame ?? target.page()).locator("main .player .stage").hover({ position: { x: 8, y: 8 } });
  await target.click();
}

/** Picks 2× in the Speed row of the settings menu of `page`, and closes the menu: a video that
 * plays to its end then takes half the time (speed.spec.ts checks the rate and the pitch). */
export async function twiceSpeed(page: Page): Promise<void> {
  await press(page.getByRole("button", { name: "Settings" }));
  await page.getByRole("menuitem", { name: /^Speed/ }).click();
  await page.getByRole("menuitemradio", { name: "2×" }).click();
  await page.keyboard.press("Escape");
}

/** Sets the seconds between the sentences and between the paragraphs in the settings menu of `page`, and closes the
 * menu. */
export async function setPauses(page: Page, seconds: { sentences: number; paragraphs: number }): Promise<void> {
  await press(page.getByRole("button", { name: "Settings" }));
  await page.getByRole("menuitem", { name: "Advanced" }).click();
  await page.getByRole("menuitem", { name: /^Pauses/ }).click();
  for (const [name, value] of [
    ["Between sentences (s)", seconds.sentences],
    ["Between paragraphs (s)", seconds.paragraphs],
  ] as const) {
    const field = page.getByRole("spinbutton", { name });
    await field.fill(String(value));
    await field.press("Enter");
  }
  await page.keyboard.press("Escape");
}

/** Checks the voice that speaks the video, as the Info dialog names it: opens Info from the settings menu,
 * waits for the text, and closes it. `frame` is the iframe of the player, when it is in one. */
export async function expectPlayingVoice(
  page: Page,
  text: string,
  frame?: FrameLocator | null | undefined,
  timeout?: number | null | undefined,
): Promise<void> {
  const player = frame ?? page;
  await press(player.locator("main .settings-button"), frame);
  await player.locator("#settings-menu [data-item=info]").click();
  // Not the dialog of the voices: it stays in the page while it closes, after a pick.
  const dialog = player.locator(".dialogs [role=dialog]:has(.playing-voice)");
  await expect(dialog.locator(".playing-voice")).toHaveText(text, timeout == null ? {} : { timeout });
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
}
