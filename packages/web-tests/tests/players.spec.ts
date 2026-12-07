import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

// The player test of #403: the engine writes keyframes at times that are not whole frames when
// it compresses a part of a move. lottie-web (the player of the web app) must play them as
// velato does (`velato_plays_keyframes_between_whole_frames` in crates/aula-render/src/lib.rs,
// on the same file). On 120×40 pixels, a white 10×20 rectangle moves from x 0 at frame 0.5 to
// x 55 at frame 3.25 while its fill fades in from 0 at frame 0.5 to 100% at frame 2.5. Under it,
// the path of a rectangle grows from 10 to 50 pixels wide from frame 0.5 to frame 4.5.
const fixture = readFileSync(
  fileURLToPath(new URL("../../../crates/aula-render/fixtures/fractional-keyframes.json", import.meta.url)),
  "utf8",
);
const lottieWeb = createRequire(fileURLToPath(new URL("../../aula-app/package.json", import.meta.url))).resolve(
  "lottie-web/build/player/lottie_light.js",
);

/** The centre x of the moving rectangle, its opacity (0 to 1) and the width of the growing one. */
function expected(frame: number): [number, number, number] {
  const t = (end: number) => Math.min(1, Math.max(0, (frame - 0.5) / (end - 0.5)));
  return [5 + 55 * t(3.25), t(2.5), 10 + 40 * t(4.5)];
}

// The page side: `measure(frame)` draws the frame with the light SVG renderer of the web app,
// at its own size, and measures it as the Rust test does.
const PAGE = `
let anim;
window.load = (json) => {
  anim = lottie.loadAnimation({ container: document.getElementById("a"), renderer: "svg", loop: false, autoplay: false, animationData: JSON.parse(json) });
};
window.measure = async (frame) => {
  anim.goToAndStop(frame, true);
  const img = new Image();
  img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(new XMLSerializer().serializeToString(document.querySelector("#a svg")));
  await img.decode();
  const g = new OffscreenCanvas(120, 40).getContext("2d");
  g.drawImage(img, 0, 0, 120, 40);
  const px = g.getImageData(0, 0, 120, 40).data;
  const grey = (x, y) => px[(y * 120 + x) * 4] / 255;
  let sum = 0, moment = 0, width = 0;
  for (let y = 0; y < 20; y++) for (let x = 0; x < 120; x++) { sum += grey(x, y); moment += grey(x, y) * (x + 0.5); }
  for (let y = 20; y < 40; y++) for (let x = 0; x < 120; x++) width += grey(x, y);
  return [moment / sum, sum / 200, width / 20];
};`;

test("lottie-web plays keyframes between whole frames", async ({ page }) => {
  await page.setContent(`<body style="margin:0"><div id="a" style="width:120px;height:40px"></div></body>`);
  await page.addScriptTag({ path: lottieWeb });
  await page.addScriptTag({ content: PAGE });
  await page.evaluate(`load(${JSON.stringify(fixture)})`);
  for (const frame of [1, 1.5, 2, 2.25, 3, 4, 5]) {
    const measured: unknown = await page.evaluate(`measure(${String(frame)})`);
    if (!Array.isArray(measured)) throw new Error("the page gave no measure");
    const [x, opacity, width] = measured.map(Number);
    const [ex, eo, ew] = expected(frame);
    expect(Math.abs((x ?? 0) - ex), `frame ${String(frame)}: x`).toBeLessThan(0.15);
    expect(Math.abs((opacity ?? 0) - eo), `frame ${String(frame)}: opacity`).toBeLessThan(0.02);
    expect(Math.abs((width ?? 0) - ew), `frame ${String(frame)}: width`).toBeLessThan(0.2);
  }
});

// The player test of the camera modes (#762): the camera of a camera mode is a null layer that is the
// parent of the content. lottie-web must draw it as velato does
// (`the_camera_moves_the_content_and_not_the_chrome` in crates/aula-render/src/player.rs, which
// writes this file). On 854×480 pixels, a white bar (the chrome, not under the camera) is at the
// top left, and a red box 120 pixels wide is at the centre. From frame 30 to 60 the camera eases
// to a scale of 1.5 and a shift of 60 pixels to the right; then it holds to frame 90.
const camera = readFileSync(
  fileURLToPath(new URL("../../../crates/aula-render/fixtures/camera.json", import.meta.url)),
  "utf8",
);

// `edges(frame, y, red)`: the first and the last x of row `y` with a red (or a white) pixel.
const EDGES = `
let cam;
window.loadCamera = (json) => {
  cam = lottie.loadAnimation({ container: document.getElementById("c"), renderer: "svg", loop: false, autoplay: false, animationData: JSON.parse(json) });
};
window.edges = async (frame, y, red) => {
  cam.goToAndStop(frame, true);
  const img = new Image();
  img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(new XMLSerializer().serializeToString(document.querySelector("#c svg")));
  await img.decode();
  const g = new OffscreenCanvas(854, 480).getContext("2d");
  g.drawImage(img, 0, 0, 854, 480);
  const px = g.getImageData(0, y, 854, 1).data;
  const hit = (x) => px[x * 4] > 128 && (red ? px[x * 4 + 1] < 128 : px[x * 4 + 1] > 128);
  let first = -1, last = -1;
  for (let x = 0; x < 854; x++) if (hit(x)) { if (first < 0) first = x; last = x; }
  return [first, last];
};`;

test("lottie-web draws the camera of a camera mode as velato does", async ({ page }) => {
  await page.setContent(`<body style="margin:0"><div id="c" style="width:854px;height:480px"></div></body>`);
  await page.addScriptTag({ path: lottieWeb });
  await page.addScriptTag({ content: EDGES });
  await page.evaluate(`loadCamera(${JSON.stringify(camera)})`);
  const edges = async (frame: number, y: number, red: boolean): Promise<number[]> => {
    const found: unknown = await page.evaluate(`edges(${String(frame)}, ${String(y)}, ${String(red)})`);
    if (!Array.isArray(found)) throw new Error("the page gave no edges");
    return found.map(Number);
  };
  // The box at rest, then half way (frame 45: the ease is at half its way), then in the hold
  // (frame 75). The edges that the page finds lose a pixel or two to antialiasing, so the test
  // compares the width and the centre with the box at rest.
  const box = async (frame: number): Promise<[number, number]> => {
    const [first = 0, last = 0] = await edges(frame, 240, true);
    return [last - first, (first + last) / 2];
  };
  const [restWidth, restCentre] = await box(10);
  expect(Math.abs(restCentre - 427)).toBeLessThanOrEqual(1);
  for (const [frame, scale, shift] of [
    [45, 1.25, 30],
    [75, 1.5, 60],
  ] as const) {
    const [width, centre] = await box(frame);
    expect(Math.abs(width / restWidth - scale), `frame ${String(frame)}: scale`).toBeLessThan(0.02);
    expect(Math.abs(centre - restCentre - shift), `frame ${String(frame)}: shift`).toBeLessThanOrEqual(1);
  }
  // The bar of the chrome does not move.
  expect(await edges(75, 36, false)).toEqual(await edges(10, 36, false));
});
