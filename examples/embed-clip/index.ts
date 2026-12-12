import { AulaVideo, say } from "@beff/aula";
import { method } from "@beff/aula-method";
import { theme } from "example-kit";
import aClipBetweenSays from "./a-clip-between-says.ts";

export default AulaVideo({
  base: method(),
  id: "embed-clip",
  music: false,
  title: say`Embed Clip`,
  theme,
  storyboard: `An example of \`embed\`: prepared clips that play between two say items while the narration is silent. The files are in \`clips/\` (video) and \`samples/\` (sound and pictures).`,
  chapters: [aClipBetweenSays],
});
