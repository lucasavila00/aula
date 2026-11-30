import { defineProject } from "@beff/lonim";
import scene from "../errors/say-first.ts";

export default defineProject({
  title: "Broken",
  article: "",
  // @ts-expect-error -- the runtime check of a chapter that is not a scene
  chapters: [scene, "02-intro/scene.ts"],
});
