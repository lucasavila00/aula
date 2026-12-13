// The loading indicator of the player is on the stage, where the viewer sees it: its box is
// inside the box of the stage. A text check alone passes for an indicator that the CSS puts off
// the stage (#992: `.stage > div` put it above the picture).
import type { Page } from "@playwright/test";

import { expect } from "@playwright/test";

/** Checks that the loading indicator shows inside the stage. */
export async function indicatorOnStage(page: Page): Promise<void> {
  const busy = await page.locator("main .player .busy").boundingBox();
  const stage = await page.locator("main .player .stage").boundingBox();
  if (!busy || !stage) throw new Error("the loading indicator or the stage has no box");
  expect(busy.width).toBeGreaterThan(0);
  expect(busy.x).toBeGreaterThanOrEqual(stage.x);
  expect(busy.y).toBeGreaterThanOrEqual(stage.y);
  expect(busy.x + busy.width).toBeLessThanOrEqual(stage.x + stage.width);
  expect(busy.y + busy.height).toBeLessThanOrEqual(stage.y + stage.height);
}
