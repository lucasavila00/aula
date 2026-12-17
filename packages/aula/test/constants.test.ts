// The constants of engine.ts, run.ts and text.ts are values, so an import does not load the
// engine. They must be the engine's own.
import { expect, test } from "vitest";

import * as E from "../src/engine.ts";
import { FPS, g2p } from "aula-engine";
import { nodeEngine } from "../src/node.ts";

test("the constants are the engine's", async () => {
  const { engine } = await g2p(await nodeEngine());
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
  }).toEqual(c);
  expect(FPS).toBe(engine.fps());
});
