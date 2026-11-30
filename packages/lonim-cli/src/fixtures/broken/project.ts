import { defineProject } from "@beff/lonim";
import scene from "../errors/say-first.ts";

export default defineProject({
  title: "Broken",
  article: "",
  // @ts-expect-error -- the runtime check of a section that is not a scene
  sections: [scene, "02-intro/scene.ts"],
});
