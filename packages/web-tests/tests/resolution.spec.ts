import { expect, type Locator, test } from "@playwright/test";

import { pickSetting, press } from "../controls.ts";
import { fakeVoice, quietVoice } from "../fake-voice.ts";

// The Resolution row of the settings menu, on the site of the fixtures: the pixels of the picture and of the caption
// while the video plays and while it does not. The test reads sizes, never a speed: the rules of Auto are in
// aula-player's test/render/client.test.ts.

const ROWS = ["Advanced", /^Resolution/];

/** The pixels of a canvas for each pixel of the screen, on its width. */
const sharpness = (canvas: Locator): Promise<number> =>
  canvas.evaluate((element) => {
    if (!(element instanceof HTMLCanvasElement)) throw new Error("not a canvas");
    return element.width / (element.getBoundingClientRect().width * devicePixelRatio);
  });

test("a picture at 50% has half the width while the video plays and all of it in a pause; the caption is always sharp; the page keeps the size", async ({
  page,
}) => {
  test.setTimeout(2 * 60_000);
  await fakeVoice(page, quietVoice, 0);
  await page.goto("bank-funding-and-solvency/");
  const main = page.locator("main");
  const picture = page.locator(".stage > canvas.frame");
  const caption = page.locator(".stage > canvas.caption");
  await expect(main).toHaveAttribute("data-working", "false", { timeout: 60_000 });
  await pickSetting(page, ROWS, "50%");
  await expect.poll(() => sharpness(picture)).toBeCloseTo(1, 2);

  await main.locator(".chapters button").nth(1).dispatchEvent("click");
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  await expect.poll(() => sharpness(picture)).toBeCloseTo(0.5, 2);
  await expect(caption).toBeVisible({ timeout: 30_000 });
  expect(await sharpness(caption)).toBeCloseTo(1, 2);

  await press(page.getByRole("button", { name: "Pause", exact: true }));
  await expect(main).toHaveAttribute("data-playback", "paused");
  await expect.poll(() => sharpness(picture)).toBeCloseTo(1, 2);
  await expect(caption).toBeVisible();
  expect(await sharpness(caption)).toBeCloseTo(1, 2);

  await page.reload();
  await expect(main).toHaveAttribute("data-working", "false", { timeout: 60_000 });
  await press(page.getByRole("button", { name: "Settings" }));
  await page.getByRole("menuitem", { name: "Advanced" }).click();
  await expect(page.getByRole("menuitem", { name: "Resolution: 50%" })).toBeVisible();
  await page.getByRole("menuitem", { name: /^Resolution/ }).click();
  await page.locator('[data-item="reset:resolution"]').click();
  await page.locator('[data-item="back:resolution"]').click();
  await expect(page.getByRole("menuitem", { name: "Resolution: Auto · 100%" })).toBeVisible();
});
