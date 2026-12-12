import { AulaVideo, say } from "@beff/aula";
import { method } from "@beff/aula-method";
import { theme } from "example-kit";
import aCupShrinks from "./a-cup-shrinks.ts";

export default AulaVideo({
  base: method(),
  id: "one-frame-streak",
  music: false,
  title: say`One Frame Streak`,
  theme,
  storyboard: `A test fixture of issue #338: a cup grows by a pure scale, then morphs into a cup of another shape. Units are schematic.`,
  chapters: [aCupShrinks],
});
