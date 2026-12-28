// The drawing of `aula draw` as one function: the native code (crates/aula-runtime/src/drawing.rs) opens the project, calls
// it, and draws the scene that it gives.

import { videoRun } from "@beff/aula";
import { diagnosticsOf, memoryStorage, settled } from "aula-engine";
import { type DrawingInput, drawingScene } from "aula-project";

import { drawnThumbnail, type ThumbnailMade } from "../chapter-work.ts";
import { bagOf, projectHost } from "./bag.ts";
import type { IsolateHost } from "./host.ts";

/** The scene of the code of `input`, or its problems: the answer of a step, as that of the thumbnail of a video. */
export async function drawing(input: DrawingInput, host: IsolateHost): Promise<ThumbnailMade> {
  await using runStorage = memoryStorage();
  const capabilities = bagOf(host, runStorage);
  await using _aulaRun = await videoRun(capabilities);
  const files = projectHost(capabilities);
  const drawn = await settled(drawingScene(capabilities, input, files, capabilities.project.load));
  const scene =
    drawn._tag === "Right"
      ? drawn.right
      : ({ _tag: "Left", left: diagnosticsOf(capabilities, drawn.left, files) } as const);
  return drawnThumbnail(scene);
}
