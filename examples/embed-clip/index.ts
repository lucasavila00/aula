import { defineProject } from "@beff/aula";
import { theme } from "example-kit";
import aClipBetweenSays from "./a-clip-between-says.ts";

export default defineProject({
  id: "embed-clip",
  music: false,
  title: "Embed Clip",
  theme,
  storyboard: `An example of \`embed\`: prepared clips that play between two say rows while the narration is silent. The files are in \`clips/\` (video) and \`samples/\` (sound and pictures).`,
  chapters: [aClipBetweenSays],
});
