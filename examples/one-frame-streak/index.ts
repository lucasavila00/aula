import { defineProject } from "@beff/aula";
import { theme } from "example-kit";
import aCupShrinks from "./a-cup-shrinks.ts";

export default defineProject({
  music: false,
  title: "One Frame Streak",
  theme,
  storyboard: `A test fixture for the spike detector (packages/dev-scripts/spikes.ts) and issue #338: a cup grows by a pure scale, then morphs into a cup of another shape. Units are schematic.`,
  chapters: [aCupShrinks],
});
