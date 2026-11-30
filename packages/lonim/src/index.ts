// `@beff/lonim`: a scene imports `m` (the Manim-style API, ./manim.ts) and `defineScene`; a
// project module imports `defineProject`:
//
//   import { m, defineScene } from "@beff/lonim";
//   import { defineProject } from "@beff/lonim";
//
// The other exports are for the runner (runScene, runTitle) and its types.
export * as m from "./manim.ts";
export { defineProject, defineScene, isProjectDefinition, isSceneDefinition, runScene, runTitle } from "./engine.ts";
export type {
  Chapter,
  Paragraph,
  Pass,
  ProjectDefinition,
  ProjectFields,
  SceneDefinition,
  SceneRun,
} from "./engine.ts";
