// The `draw` capability of the tests that need no contact sheet, and the `ffmpeg` one.
import { spawn } from "node:child_process";
import path from "node:path";

import { nodeEngine } from "@beff/aula/node";
import type { AssetsCapability, RunStorageCapability } from "aula-engine";
import type { SpawnCapability } from "aula-project/node";
import type { FsCapability } from "aula-voice/node";
import { Capabilities } from "@beff/diy";

import type { Drawing, Ffmpeg } from "../../src/capabilities.ts";
import { run } from "../../src/process.ts";
import { clip } from "../../src/render-task.ts";
import { RENDERER } from "../../src/renderer.ts";
import { stillPng } from "../../src/still-png.ts";
import { testFs } from "./capabilities.ts";

/** What the drawing uses. */
const used = Capabilities.create<AssetsCapability | FsCapability | RunStorageCapability | SpawnCapability>({
  ...(await nodeEngine()),
  fs: testFs,
  spawn,
});

/** Gives the path of a contact sheet and draws no picture of it. The first frame and the videos are
 * drawn, on this thread. */
export const testDrawing: Drawing = {
  pictures: ({ out, page }) => Promise.resolve(path.join(out, page.folder, page.file)),
  firstFrame: (scene) => stillPng(used, scene),
  clip: (job) => clip(used, job),
  renderer: async () => new Uint8Array(await used.assets.packaged(RENDERER)),
};

export const testFfmpeg: Ffmpeg = (args) => run(used, "ffmpeg", args, {});
