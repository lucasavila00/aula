// A click on a control of the player, as a viewer with a mouse does it. During play the controls
// over the picture hide, and a hidden control takes no click (#1039): the viewer moves the mouse
// over the player first, which shows them.
import type { Locator } from "@playwright/test";

/** Moves the mouse over the player of `target`'s page, then clicks `target`. */
export async function press(target: Locator): Promise<void> {
  await target
    .page()
    .locator("main .player .stage")
    .hover({ position: { x: 8, y: 8 } });
  await target.click();
}
