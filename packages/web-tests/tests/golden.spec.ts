import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import type { Page } from "@playwright/test";

import { expect } from "@playwright/test";
import { FRAMES, GOLDEN, type Golden } from "../golden-frames.ts";
import { goldenServer } from "../hosted-media.ts";
import { test, waitForPage } from "../test.ts";

// The golden frames of the web player (#925): the frames of
// packages/web-tests/golden-frames/frames.json, shown by the player of the fixtures
// as a host serves them (`goldenServer`). In the speech of that host word i of a sentence starts at 0.3·i
// seconds of the sentence, so the clock of each chapter is the clock of the export's golden frames
// (packages/dev-scripts/test/golden-frames.test.ts). Nothing depends on the time of the run, on
// audio or on the fonts of the machine: the scene has its own glyphs, and the page is paused at
// the frame.
//
// For each frame, the test checks two things:
//
// 1. The canvas of the player is its baseline of this browser (`toMatchSnapshot`), in
//    golden.spec.ts-snapshots/. The baselines are made on Linux, by CI.
// 2. The canvas and the export's golden frame have the same pixels, within a small bound: the
//    player draws with Canvas 2D and the export with vello_cpu, so the edges of the shapes and the
//    glyphs differ a little, and nothing else.
//
// The stage is 427×240 CSS pixels at 1 device pixel each: half of the 854×480 scene, the size of
// the export's golden frames. `pnpm golden:update` updates the baselines
// (packages/web-tests/README.md).

declare global {
  interface Window {
    /** The RGBA pixels of a PNG file, in base64. */
    pixels(base64: string): Promise<Uint8ClampedArray>;
  }
}

/** The size of a golden frame. */
const WIDTH = 427;
const HEIGHT = 240;

/** The player at the size of a golden frame, at a whole pixel, with nothing over the canvas: no
 * controls (#1039). */
const stageStyle = (width: number, height: number): string => `
.player { width: ${String(width)}px !important; height: ${String(height)}px !important; max-width: none !important; margin: 0 !important; border-radius: 0 !important; }
.stage { aspect-ratio: auto !important; }
.stage > :not(canvas), .player > :not(.stage) { visibility: hidden !important; }
`;

// The page side: the RGBA pixels of a PNG file (base64) at its own size.
const PAGE = `
window.pixels = async (base64) => {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  const image = document.createElement("img");
  image.src = URL.createObjectURL(new Blob([bytes], { type: "image/png" }));
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext("2d");
  context.drawImage(image, 0, 0);
  return context.getImageData(0, 0, canvas.width, canvas.height).data;
};
window.withCaption = async (base64) => {
  const image = document.createElement("img");
  image.src = "data:image/png;base64," + base64;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext("2d");
  context.drawImage(image, 0, 0);
  const caption = document.querySelector(".stage > canvas.caption");
  const top = caption.getBoundingClientRect().top - caption.parentElement.getBoundingClientRect().top;
  context.drawImage(caption, 0, Math.round(top));
  return canvas.toDataURL("image/png").split(",")[1];
};`;

/** The page side: keeps the last frame that the paint worker painted, as `window.paintedFrame`. The marks of the page say
 * which frame it asked for. A slow worker paints it later, and the canvas shows the frame before until then. */
function watchPaints(): void {
  /** The frames that the page asked for, by the id of the call (aula-player's workers/calls.ts). */
  const asked = new Map<number, { index: number | null | undefined; seconds: number }>();
  const watch = (worker: Worker): Worker => {
    const post = worker.postMessage.bind(worker);
    worker.postMessage = (message, transfer?: Transferable[] | StructuredSerializeOptions | null | undefined): void => {
      if (message.kind === "call" && message.name === "take" && message.arg.kind === "show")
        asked.set(message.id, { index: message.arg.index, seconds: message.arg.seconds });
      if (Array.isArray(transfer)) post(message, transfer);
      else post(message, transfer ?? {});
    };
    worker.addEventListener("message", ({ data }) => {
      const frame = data.kind === "result" ? asked.get(data.id) : null;
      if (frame != null) Reflect.set(window, "paintedFrame", frame);
    });
    return worker;
  };
  Object.defineProperty(window, "Worker", {
    value: new Proxy(Worker, {
      construct: (real, args: ConstructorParameters<typeof Worker>): object => {
        const worker = new real(...args);
        return args[1]?.name === "aula-paint" ? watch(worker) : worker;
      },
    }),
  });
}

/** How far the picture `shown` is from the picture `exported` (PNG files of WIDTH×HEIGHT): the mean
 * difference of a channel, and the pixels that are far from every pixel of the export around them
 * (its 3×3 pixels): more than 24 in a channel. An edge that the two renderers put a pixel apart,
 * or blend another way, is near a pixel of the export; a moved shape, a missing glyph or another
 * colour is not. The page decodes the files and compares them: their pixels are many numbers to send to the test. */
const compare = (
  page: Page,
  shown: Buffer,
  exported: Buffer,
): Promise<{ sizes: number[]; mean: number; far: number }> =>
  page.evaluate(
    async ({ files, width, height }) => {
      const [a, b] = await Promise.all([window.pixels(files[0]), window.pixels(files[1])]);
      let sum = 0;
      let far = 0;
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const i = (y * width + x) * 4;
          for (let k = 0; k < 3; k++) sum += Math.abs((a[i + k] ?? 0) - (b[i + k] ?? 0));
          let nearest = Number.POSITIVE_INFINITY;
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              const [u, v] = [Math.min(Math.max(x + dx, 0), width - 1), Math.min(Math.max(y + dy, 0), height - 1)];
              const j = (v * width + u) * 4;
              let most = 0;
              for (let k = 0; k < 3; k++) most = Math.max(most, Math.abs((a[i + k] ?? 0) - (b[j + k] ?? 0)));
              nearest = Math.min(nearest, most);
            }
          }
          if (nearest > 24) far++;
        }
      }
      return { sizes: [a.length, b.length], mean: sum / (width * height * 3), far };
    },
    { files: [shown.toString("base64"), exported.toString("base64")] as const, width: WIDTH, height: HEIGHT },
  );

/** Seeks to frame `frame` of chapter `chapter` of the video of the page (chapter 0 starts at 0),
 * from the tick of the chapter on the seek bar. Returns the second of the seek. */
async function seekFrame(page: Page, chapter: number, frame: number): Promise<number> {
  return page.evaluate(
    ({ index, at }) => {
      const seek = document.querySelector<HTMLInputElement>(".seek");
      if (!seek) throw new Error("no seek bar");
      const tick = document.querySelectorAll<HTMLElement>(".ticks span")[index - 1];
      if (index > 0 && !tick) throw new Error(`no tick for chapter ${String(index)}`);
      const start = tick ? (Number.parseFloat(tick.style.left) / 100) * Number(seek.max) : 0;
      // The player paints the exact second. The browser gives the place of the tick with 6 digits, some microseconds
      // from the start of the chapter, which is on a frame: the nearest frame is the exact second.
      const to = Math.round(start * 60 + at) / 60;
      seek.value = String(to);
      seek.dispatchEvent(new Event("change", { bubbles: true }));
      return to;
    },
    { index: chapter, at: frame },
  );
}

/** Shows frame `frame` of chapter `chapter` of the video of the page, paused. */
async function showFrame(page: Page, chapter: number, frame: number): Promise<void> {
  const main = page.locator("main");
  const done = async (): Promise<void> => {
    await expect(page.locator(".stage > canvas.frame")).toHaveAttribute("data-index", String(chapter), {
      timeout: 60_000,
    });
    await expect(main).toHaveAttribute("data-working", "false", { timeout: 2 * 60_000 });
    await expect(main).not.toHaveAttribute("data-playback", "playing");
  };
  await expect(main).toHaveAttribute("data-working", "false", { timeout: 2 * 60_000 });
  // The seek bar gets its length on the next animation frame. Until then its length is 0, and it
  // turns each seek into a seek to second 0.
  await expect(page.locator(".seek")).not.toHaveAttribute("max", "0");
  expect(await seekFrame(page, chapter, frame)).toBeGreaterThan(0);
  await done();
  await waitForPage(
    page,
    ({ index, seconds }) => {
      const painted = Reflect.get(window, "paintedFrame");
      return painted?.index === index && Math.abs(painted.seconds - seconds) < 1 / 120;
    },
    { index: chapter, seconds: frame / 60 },
    { timeout: 60_000 },
  );
}

test.use({ deviceScaleFactor: 1, viewport: { width: 1280, height: 720 } });

/** The golden frame `name` of frames.json. */
function goldenNamed(name: string): Golden {
  const golden = FRAMES.find((one) => one.name === name);
  if (golden == null) throw new Error(`frames.json has no frame ${name}`);
  return golden;
}

/** The frames of each example, in the order of frames.json. */
const EXAMPLES = Map.groupBy(FRAMES, (golden) => golden.example);

/** The paint worker of the page. */
function paintWorker(page: Page) {
  const worker = page.workers().find((one) => one.url().includes("paint-worker"));
  if (worker == null) throw new Error("the page has no paint worker");
  return worker;
}

/** The worker side: keeps the canvas of the stage, as `stageCanvas`. The last step of each paint is a copy to the stage
 * (aula-player's render/stage.ts). */
function keepStage({ width, height }: { width: number; height: number }): void {
  const contexts = OffscreenCanvasRenderingContext2D.prototype;
  const drawImage = new Proxy(Reflect.get(contexts, "drawImage"), {
    apply: (draw, context: OffscreenCanvasRenderingContext2D, args) => {
      const { canvas } = context;
      if (canvas.width === width && canvas.height === height) Reflect.set(self, "stageCanvas", canvas);
      Reflect.apply(draw, context, args);
    },
  });
  Object.defineProperty(contexts, "drawImage", { value: drawImage });
}

/** The page side: adds the style `css` when the page has its first element, before the player loads a picture. The player
 * keeps the bitmaps of a larger stage when the stage gets smaller, and draws other pixels with them. */
function styleFromTheStart(css: string): void {
  new MutationObserver((_, observer) => {
    observer.disconnect();
    const style = document.createElement("style");
    style.textContent = css;
    document.documentElement.append(style);
  }).observe(document, { childList: true });
}

/** Opens the video `example` of `server` with a player of `width`×`height` pixels. */
async function openStage(page: Page, server: string, example: string, width: number, height: number): Promise<void> {
  await page.addInitScript(PAGE);
  await page.addInitScript(watchPaints);
  await page.addInitScript(styleFromTheStart, stageStyle(width, height));
  await page.goto(`${server}${example}/`);
  const canvas = page.locator(".stage > canvas.frame");
  await expect(canvas).toHaveAttribute("data-textures-ready", "true", { timeout: 60_000 });
  await paintWorker(page).evaluate(keepStage, { width, height });
}

/** Waits until the paint worker has the bitmaps of the pictures of `golden`'s chapter, for the size of the player. */
async function waitForPictures(page: Page, golden: Golden): Promise<void> {
  const canvas = page.locator(".stage > canvas.frame");
  await expect(canvas).toHaveAttribute("data-prepared", new RegExp(`(^| )${String(golden.chapter)}:`, "u"), {
    timeout: 60_000,
  });
  await expect(canvas).toHaveAttribute("data-textures-ready", "true", { timeout: 60_000 });
}

/** The picture on the stage with its caption, as a PNG file. The paint worker gives the picture, not a screenshot: a screenshot of WebKit can show
 * the canvas of a worker empty or with an old picture, while the screen has the right one. */
async function stagePicture(page: Page): Promise<Buffer> {
  const canvas = page.locator(".stage > canvas.frame");
  await expect(canvas).toBeVisible();
  // The bars around the picture are clear: the colour of the player is behind them.
  const background = await page.locator(".player").evaluate((player) => getComputedStyle(player).backgroundColor);
  const picture = await paintWorker(page).evaluate(async (color) => {
    const stage: OffscreenCanvas = Reflect.get(self, "stageCanvas");
    const copy = new OffscreenCanvas(stage.width, stage.height);
    const context = copy.getContext("2d");
    if (context == null) throw new Error("the worker has no Canvas 2D");
    context.fillStyle = color;
    context.fillRect(0, 0, copy.width, copy.height);
    context.drawImage(stage, 0, 0);
    const file = await copy.convertToBlob({ type: "image/png" });
    return [...new Uint8Array(await file.arrayBuffer())];
  }, background);
  const png = Buffer.from(picture);
  // The caption has its own canvas over the picture.
  if (await page.locator(".stage > canvas.caption").isHidden()) return png;
  const both = await page.evaluate<string>(`window.withCaption(${JSON.stringify(png.toString("base64"))})`);
  return Buffer.from(both, "base64");
}

// One page for each example: it opens the video one time, and each frame of
// the example is a seek on that page. The frame does not depend on what the page showed before.
for (const [example, frames] of EXAMPLES) {
  test.describe(example, () => {
    test.describe.configure({ mode: "serial" });
    let page: Page;
    let server: Awaited<ReturnType<typeof goldenServer>>;

    test.beforeAll(async ({ browser }) => {
      page = await browser.newPage();
      server = await goldenServer([example]);
      await openStage(page, server.url, example, WIDTH, HEIGHT);
      // The golden frames are frames of the scene: the player's captions setting is off, so the
      // render worker draws no caption over them.
      const captions = page.locator(".controls .captions");
      await captions.dispatchEvent("click");
      await expect(captions).toHaveAttribute("aria-pressed", "false");
    });

    test.afterAll(async () => {
      // A failed beforeAll opened no page.
      await page?.close();
      await server?.[Symbol.asyncDispose]();
    });

    for (const golden of frames) {
      test(`the player draws the golden frame ${golden.name}: ${golden.shows}`, async () => {
        test.setTimeout(4 * 60_000);
        await showFrame(page, golden.chapter, golden.frame);
        const canvas = page.locator(".stage > canvas.frame");
        await waitForPictures(page, golden);
        expect(await canvas.boundingBox()).toEqual({
          x: expect.any(Number),
          y: expect.any(Number),
          width: WIDTH,
          height: HEIGHT,
        });

        // 1. The baseline of this browser.
        const picture = await stagePicture(page);
        expect(picture).toMatchSnapshot(`${golden.name}.png`, { threshold: 0, maxDiffPixels: 0 });

        // 2. The export's golden frame.
        const exported = readFileSync(fileURLToPath(new URL(`${golden.name}.png`, GOLDEN)));
        const { sizes, mean, far } = await compare(page, picture, exported);
        expect(sizes).toEqual([WIDTH * HEIGHT * 4, WIDTH * HEIGHT * 4]);
        const share = far / (WIDTH * HEIGHT);
        test.info().annotations.push({
          type: "player against export",
          description: `mean ${mean.toFixed(3)}, far ${(share * 100).toFixed(3)}%`,
        });
        expect(mean, "the mean difference of a channel").toBeLessThan(2.5);
        expect(share, "the share of pixels that are far from the export's pixels around them").toBeLessThan(0.01);
      });
    }
  });
}

/** Players with more pixels than one hidden canvas of the player has (`LIMITS` of aula-player): the player draws the
 * picture in strips. An edge between two strips goes through what `shows` says. */
const IN_STRIPS = [
  { name: "strips-text", golden: "text", width: 2560, height: 1440, caption: false, shows: "letters" },
  {
    name: "strips-pictures",
    golden: "picture-overlap",
    width: 2200,
    height: 2520,
    caption: true,
    shows: "turned pictures, and the caption",
  },
] as const;

for (const { name, golden: of, width, height, caption, shows } of IN_STRIPS) {
  test(`the player draws the golden frame ${name}, in strips with an edge through ${shows} (#3363)`, async ({
    page,
  }) => {
    test.setTimeout(4 * 60_000);
    const golden = goldenNamed(of);
    await page.setViewportSize({ width, height });
    await using server = await goldenServer([golden.example]);
    await openStage(page, server.url, golden.example, width, height);
    if (!caption) await page.locator(".controls .captions").dispatchEvent("click");
    await showFrame(page, golden.chapter, golden.frame);
    await waitForPictures(page, golden);
    await expect(page.locator("main .caption-text")).toHaveText(caption ? /\S/u : "");
    const canvas = page.locator(".stage > canvas.frame");
    await expect(canvas).toHaveAttribute("width", String(width));
    await expect(canvas).toHaveAttribute("height", String(height));
    expect(await stagePicture(page)).toMatchSnapshot(`${name}.png`, { threshold: 0, maxDiffPixels: 0 });
  });
}

/** The captions with the spoken word (#3824): the render worker draws it bold and in the other colour. Each still is
 * the canvas of the caption alone, at the size that a viewer sees, at the moment of the golden frame `chart`. */
for (const colors of ["white-on-dark", "yellow-on-dark"]) {
  for (const size of ["small", "medium", "large"]) {
    test(`the player draws the spoken word in the ${size} captions, ${colors}`, async ({ page }) => {
      test.setTimeout(4 * 60_000);
      await page.addInitScript(
        (kept) => {
          for (const [key, value] of kept) localStorage.setItem(key, value);
        },
        [
          ["aula.captions", JSON.stringify({ on: true, size })],
          ["aula.captions.colors", JSON.stringify({ colors })],
          ["aula.captionWords", JSON.stringify({ on: true })],
        ] as const,
      );
      const golden = goldenNamed("chart");
      await using server = await goldenServer([golden.example]);
      await openStage(page, server.url, golden.example, 854, 480);
      await showFrame(page, golden.chapter, golden.frame);
      await expect(page.locator("main .caption-text")).toHaveText(/\S/u);
      const caption = page.locator(".stage > canvas.caption");
      await expect(caption).toBeVisible();
      const png = await caption.evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL("image/png").split(",")[1]);
      expect(Buffer.from(png ?? "", "base64")).toMatchSnapshot(`caption-${colors}-${size}.png`, {
        threshold: 0,
        maxDiffPixels: 0,
      });
    });
  }
}
