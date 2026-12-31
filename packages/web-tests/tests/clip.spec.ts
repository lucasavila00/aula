import { expect, type Page } from "@playwright/test";
import { press } from "../controls.ts";
import { fakeVoice, quietVoice } from "../fake-voice.ts";
import { test } from "../test.ts";

// The clip of an `embed` in the page of a video (fixtures/embed-clip): it takes the place of the world of its chapter,
// and a logo in screen space stays over it. The test reads the pixels of the screen. A fake voice speaks silence at
// once (fake-voice.ts).

/** Hides the controls and the captions: they are over the picture. */
const ONLY_THE_PICTURE = `.stage > :not(canvas.frame, .embed), .player > :not(.stage) { visibility: hidden !important; }`;

/** The places of the logo, of the middle of the picture and of the notice band, as shares of the picture. */
const PLACES = [
  [0.5 - 5 / 14.22, 0.5 - 2.6 / 8],
  [0.5, 0.5],
  [0.5, 0.98],
] as const;

/** The colours at them: the logo, the picture of the clip, which is a JPEG file, and the background of the video. */
const COLORS = { logo: [255, 0, 0], clip: [45, 106, 78], background: [17, 21, 27] };

/** What the screen shows at `PLACES`: the name of its colour in `COLORS`, or the colour. */
async function shown(page: Page): Promise<string[]> {
  const png = await page.locator(".stage").screenshot({ style: ONLY_THE_PICTURE });
  const colors = await page.evaluate(
    async ([base64, places]) => {
      const image = new Image();
      image.src = `data:image/png;base64,${base64}`;
      await image.decode();
      const canvas = new OffscreenCanvas(image.naturalWidth, image.naturalHeight);
      const context = canvas.getContext("2d");
      if (context == null) throw new Error("the page has no Canvas 2D");
      context.drawImage(image, 0, 0);
      return places.map(([x, y]) => [
        ...context.getImageData(Math.floor(x * canvas.width), Math.floor(y * canvas.height), 1, 1).data.subarray(0, 3),
      ]);
    },
    [png.toString("base64"), PLACES] as const,
  );
  return colors.map((color) => {
    const near = Object.entries(COLORS).find(([, own]) => own.every((x, k) => Math.abs(x - (color[k] ?? 0)) <= 4));
    return near?.[0] ?? color.join(" ");
  });
}

/** Seeks to the second `second` of the video. */
const seek = (page: Page, second: number): Promise<void> =>
  page.locator(".seek").evaluate((bar: HTMLInputElement, to) => {
    bar.value = String(to);
    bar.dispatchEvent(new Event("change", { bubbles: true }));
  }, second);

test("a clip takes the place of the world below a logo, and no frame is empty at its end", async ({ page }) => {
  await fakeVoice(page, quietVoice, 20);
  await page.goto("/embed-clip/");
  const main = page.locator("main");
  await expect(main).toHaveAttribute("data-working", "false", { timeout: 30_000 });
  await expect(page.locator(".seek")).not.toHaveAttribute("max", "0");

  // The last clip with a picture: after it, a sound plays alone and the world shows. The time of a clip depends on the
  // voice.
  const clip = page.locator(".embed").nth(3);
  const length = Number(await page.locator(".seek").getAttribute("max"));
  let at = 0;
  while (await clip.isHidden()) {
    at += 0.5;
    expect(at).toBeLessThan(length);
    await seek(page, at);
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  }
  await expect.poll(() => shown(page)).toEqual(["logo", "clip", "background"]);

  // It plays past the end of the clip: the clip stays below the canvas on each frame of the page, so there is a picture
  // until the world covers it. The test takes no screenshot and reads no canvas while the video plays: Firefox then
  // sometimes stops the page for 10 s.
  await clip.evaluate((element: HTMLElement) => {
    const look = (): void => {
      if (element.hidden) Reflect.set(window, "clipWentAway", true);
      requestAnimationFrame(look);
    };
    look();
  });
  await press(page.locator("main button.play"));
  // The clip has 1.6 s, and it started at most 0.5 s before `at`.
  await expect
    .poll(async () => Number(await page.locator(".seek").inputValue()), { timeout: 10_000 })
    .toBeGreaterThan(at + 2);
  await press(page.locator("main button.play"));
  await expect(main).toHaveAttribute("data-playback", "paused");
  expect(await page.evaluate(() => Reflect.get(window, "clipWentAway"))).toBeUndefined();
  const [logo, middle, band] = await shown(page);
  expect([logo, band]).toEqual(["logo", "background"]);
  expect(["clip", "background"]).not.toContain(middle);

  // A seek back into the clip.
  await seek(page, at);
  await expect.poll(() => shown(page)).toEqual(["logo", "clip", "background"]);
});
