import { expect, type Page } from "@playwright/test";
import { clipPlayed, press, seekTo, showClip } from "../controls.ts";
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

test("the clips in MP4 and WebM play; a clip takes the place of the world below a logo, and no frame is empty at its end", async ({
  page,
}) => {
  await fakeVoice(page, quietVoice, 20);
  await page.goto("/embed-clip/");
  const main = page.locator("main");
  // The first clip is a video in MP4, and the second one is a video in WebM.
  for (const place of [0, 1]) {
    await showClip(page, page.locator(".embed").nth(place));
    await press(page.locator("main button.play"));
    await clipPlayed(page.locator(".embed").nth(place).locator("video"));
    await expect(page.getByRole("alert")).toBeHidden();
    await press(page.locator("main button.play"));
    await expect(main).toHaveAttribute("data-playback", "paused");
  }

  // The last clip with a picture: after it, a sound plays alone and the world shows.
  const clip = page.locator(".embed").nth(3);
  const at = await showClip(page, clip);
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
  // The clip has less than 2 s, and it started before `at`.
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
  await seekTo(page, at);
  await expect.poll(() => shown(page)).toEqual(["logo", "clip", "background"]);
});
