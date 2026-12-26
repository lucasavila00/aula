// The drawing of `aula draw` as one function: the native code (crates/aula-runtime/src/drawing.rs) opens the project, calls
// it, and draws the scene that it gives. The code of the drawing gets only what is in `DrawingHost`.

import { videoRun } from "@beff/aula";
import { Capabilities } from "@beff/diy";
import {
  type AssetsCapability,
  type Diagnostic,
  diagnosticsOf,
  type Either,
  type HighlightCapability,
  memoryStorage,
  type RunStorageCapability,
  type SceneFile,
  settled,
  type TexCapability,
  texClientOf,
} from "aula-engine";
import { type DrawingInput, drawingScene } from "aula-project";

import type { ProjectCapability } from "../capabilities.ts";
import { projectHost } from "../video.ts";
import type { DrawingHost } from "./host.ts";
import { mathjax } from "./mathjax.ts";

/** The scene of the code of `input`, or its problems. */
export async function drawing(input: DrawingInput, host: DrawingHost): Promise<Either<Diagnostic[], SceneFile>> {
  await using runStorage = memoryStorage();
  type Own = AssetsCapability | HighlightCapability | ProjectCapability | RunStorageCapability | TexCapability;
  const capabilities: Capabilities<Own> = Capabilities.create<Own>({
    runStorage,
    assets: {
      wasm: async ({ href }) => host.wasm(href),
      hosted: async ({ name }) => ({ _tag: "Left", left: `a drawing does not use ${name}` }),
    },
    highlight: host.highlight,
    project: host.project,
    tex: () => texClientOf(capabilities, mathjax()),
  });
  await using _aulaRun = await videoRun(capabilities);
  const files = projectHost(capabilities, () => true);
  const drawn = await settled(drawingScene(capabilities, input, files, () => capabilities.project.load()));
  return drawn._tag === "Right" ? drawn.right : { _tag: "Left", left: diagnosticsOf(capabilities, drawn.left, files) };
}
