// The stack frames of an error in the browser (`Host.frames` of the app). The chapter code runs
// from esbuild bundles, so every frame is mapped back through the bundle's source map to the
// original file (a path from the workspace root), line and column: the engine and the diagnostics
// then name the same places as the CLI does. @beff/aula-video reads the stack lines and keeps the
// source map of each loaded bundle.

import { bundleFrames, original } from "@beff/aula-video";

export { original, registerSourceMap } from "@beff/aula-video";

/** The frames of an error in the browser, each at its original place. */
export const frames = bundleFrames(original);
