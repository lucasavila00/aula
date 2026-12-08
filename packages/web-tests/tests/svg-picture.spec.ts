import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { expect, test } from "@playwright/test";

// An SVG of `m.Image` (#887): the web player draws the file on the page at the size of its
// bitmap (packages/aula-app/src/view.ts, `decodePictures`), and the export draws it with resvg
// (crates/aula-render). For the same size, the two give the same pixels within a small bound.
// fixtures/logo-320x160.png is resvg's picture of the fixture at 320×160: a Rust test of
// crates/aula-render/src/picture.rs checks that it is.
const LOGO = fileURLToPath(new URL("../../../examples/image-scene/pictures/logo.svg", import.meta.url));
const EXPORT = fileURLToPath(new URL("../fixtures/logo-320x160.png", import.meta.url));

// The page side: the RGBA pixels of a picture file drawn on a canvas of `w`×`h`, as the page
// draws an SVG picture for the render worker.
const PAGE = `
window.pixels = async (url, w, h) => {
  const image = document.createElement("img");
  image.src = url;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const context = canvas.getContext("2d");
  context.drawImage(image, 0, 0, w, h);
  return [...context.getImageData(0, 0, w, h).data];
};`;

test("the web player draws an SVG picture with the export's pixels, within a small bound", async ({ page }) => {
  await page.route("http://localhost:9/**", async (route) => {
    const name = new URL(route.request().url()).pathname;
    if (name === "/logo.svg") await route.fulfill({ body: readFileSync(LOGO), contentType: "image/svg+xml" });
    else if (name === "/export.png") await route.fulfill({ body: readFileSync(EXPORT), contentType: "image/png" });
    else await route.fulfill({ body: `<script>${PAGE}</script>`, contentType: "text/html" });
  });
  await page.goto("http://localhost:9/");
  const [w, h] = [320, 160];
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- window.pixels gives a list of bytes
  const browser = (await page.evaluate(`window.pixels("/logo.svg", ${String(w)}, ${String(h)})`)) as number[];
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the same
  const exported = (await page.evaluate(`window.pixels("/export.png", ${String(w)}, ${String(h)})`)) as number[];
  expect(browser).toHaveLength(w * h * 4);
  expect(exported).toHaveLength(w * h * 4);
  let sum = 0;
  let edges = 0;
  for (let i = 0; i < browser.length; i++) {
    const d = Math.abs((browser[i] ?? 0) - (exported[i] ?? 0));
    sum += d;
    // Only the anti-aliased edge of the circle may differ by much.
    if (d > 24) edges++;
  }
  expect(sum / browser.length, "the mean difference of a channel").toBeLessThan(2);
  expect(edges / (w * h), "the share of pixels that differ by much").toBeLessThan(0.02);
  // The gradient at 1/16 and 15/16 of the width, above the circle: the colours of the file.
  for (const x of [20, 300]) {
    const at = (10 * w + x) * 4;
    const t = (x + 0.5) / w;
    const want = [0x7b + (0x00 - 0x7b) * t, 0x2f + (0xd4 - 0x2f) * t, 0xf7 + (0xff - 0xf7) * t];
    for (let k = 0; k < 3; k++) expect(Math.abs((browser[at + k] ?? 0) - (want[k] ?? 0))).toBeLessThanOrEqual(4);
  }
});
