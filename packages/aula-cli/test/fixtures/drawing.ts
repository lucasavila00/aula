// The `draw` capability of the tests that need no contact sheet.
import path from "node:path";

import { nodeEngine } from "@beff/aula/node";

import type { Drawing } from "../../src/capabilities.ts";
import { stillPng } from "../../src/still-png.ts";

/** The root bag of a test. */
const tested = await nodeEngine();

/** Gives the path of a contact sheet and draws no picture of it. The first frame is drawn. */
export const testDrawing: Drawing = {
  pictures: ({ out, page }) => Promise.resolve(path.join(out, page.folder, page.file)),
  firstFrame: (scene) => stillPng(tested, scene),
};
