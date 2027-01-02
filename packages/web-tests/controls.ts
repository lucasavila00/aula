// A click on a control of the player, as a viewer with a mouse does it. During play the controls
// over the picture hide, and a hidden control takes no click (#1039): the viewer moves the mouse
// over the player first, which shows them.
import { expect, type FrameLocator, type Locator, type Page } from "@playwright/test";

/** Moves the mouse over the player of `target`'s page, then clicks `target`. `frame` is the
 * iframe of `target` when the player is in one (the app's video page). */
export async function press(target: Locator, frame?: FrameLocator | null | undefined): Promise<void> {
  await (frame ?? target.page()).locator("main .player").hover({ position: { x: 8, y: 8 } });
  await target.click();
}

/** Seeks to the second `second` of the video. */
export const seekTo = (page: Page, second: number): Promise<void> =>
  page.locator(".seek").evaluate((bar: HTMLInputElement, to) => {
    bar.value = String(to);
    bar.dispatchEvent(new Event("change", { bubbles: true }));
  }, second);

/** Seeks in the paused video of `page` to a second where `clip` shows, and gives it. The time of a clip depends on the voice. A
 * clip of the fixture `embed-clip` has 1.6 s, and each step is shorter. */
export async function showClip(page: Page, clip: Locator): Promise<number> {
  await expect(page.locator("main")).toHaveAttribute("data-working", "false", { timeout: 30_000 });
  await expect(page.locator(".seek")).not.toHaveAttribute("max", "0");
  const length = Number(await page.locator(".seek").getAttribute("max"));
  let at = 0;
  while (await clip.isHidden()) {
    at += 1.5;
    expect(at).toBeLessThan(length);
    await seekTo(page, at);
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  }
  return at;
}

/** Picks 2× in the Speed row of the settings menu of `page`, and closes the menu: a video that
 * plays to its end then takes half the time (speed.spec.ts checks the rate and the pitch). */
export const twiceSpeed = (page: Page): Promise<void> => pickSetting(page, [/^Speed/], "2×");

/** Picks `option` in the settings menu of `page`, in the submenu that the rows `rows` open, and closes the menu. */
export async function pickSetting(page: Page, rows: readonly (RegExp | string)[], option: string): Promise<void> {
  await press(page.getByRole("button", { name: "Settings" }));
  for (const name of rows) await page.getByRole("menuitem", { name }).click();
  await page.getByRole("menuitemradio", { name: option, exact: true }).click();
  await page.keyboard.press("Escape");
}

/** Checks the voice of the Narrator row of the settings menu, which it opens and closes. `frame` is the iframe of the player, when it
 * is in one. */
export async function expectNarrator(page: Page, name: string, frame?: FrameLocator | null | undefined): Promise<void> {
  const player = frame ?? page;
  await press(player.locator("main .settings-button"), frame);
  const row = player.locator("#settings-menu [data-item=narrator]");
  await expect(row.locator(".value")).toContainText(name);
  await page.keyboard.press("Escape");
  await expect(row).toBeHidden();
}

/** Makes the open dialog `dialog` stay in its transition when it closes, until the test calls the function that this gives. What
 * the test does while the dialog closes then does not depend on the speed of the computer. A dialog that closes has no
 * role for the browser: find `dialog` by CSS. */
export async function holdClose(dialog: Locator): Promise<() => Promise<void>> {
  const finish = (): Promise<void> =>
    dialog.evaluate((element) => {
      for (const animation of element.getAnimations()) animation.finish();
    });
  // A close in the middle of the opening transition is shorter than its duration.
  await finish();
  await dialog.evaluate((element) => {
    if (element instanceof HTMLElement) element.style.transitionDuration = "60s";
  });
  return finish;
}
