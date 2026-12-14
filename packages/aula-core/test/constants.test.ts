// The constants of engine.ts, run.ts and text.ts are values, so an import does not load the
// engine. They must be the engine's own.
import { expect, test } from "vitest";

import * as E from "../src/engine.ts";
import { engine, loadEngine } from "../src/load.ts";
import { FPS } from "../src/run.ts";
import { LEAD_MARGIN, TRAIL_MARGIN } from "../src/text.ts";

test("the constants are the engine's", async () => {
  await loadEngine();
  const c = engine.constants();
  expect({
    origin: E.ORIGIN,
    up: E.UP,
    down: E.DOWN,
    left: E.LEFT,
    right: E.RIGHT,
    ul: E.UL,
    ur: E.UR,
    dl: E.DL,
    dr: E.DR,
    frameWidth: E.FRAME_WIDTH,
    frameHeight: E.FRAME_HEIGHT,
    pixelWidth: E.PIXEL_WIDTH,
    white: E.WHITE,
    black: E.BLACK,
    yellow: E.PURE_YELLOW,
    leadMargin: LEAD_MARGIN,
    trailMargin: TRAIL_MARGIN,
  }).toEqual(c);
  expect(FPS).toBe(engine.fps());
});
