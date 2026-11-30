// `@beff/lonim`: a scene imports `m` (the Manim-style API, ./manim.ts) and `defineScene`:
//
//   import { m, defineScene } from "@beff/lonim";
//
// The other exports are for the runner (runScene, runTitle) and its types.
export * as m from "./manim.ts";
export { defineScene, isSceneDefinition, runScene, runTitle } from "./engine.ts";
export type { Chapter, Paragraph, Pass, SceneDefinition, SceneRun } from "./engine.ts";
