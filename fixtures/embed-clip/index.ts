import { AulaVideo, say } from "@beff/aula";
import { theme } from "../../examples/example-kit/index.ts";

export default AulaVideo({
  id: "embed-clip",
  music: false,
  title: say`Embed Clip`,
  theme,
  storyboard: `An example of \`embed\`: prepared clips that play between two say items while the narration is silent. The files are in \`clips/\` (video) and \`samples/\` (sound and pictures).`,
  thumbnail: () => import("./thumbnail.ts"),
  chapters: [() => import("./a-clip-between-says.ts")],
});
