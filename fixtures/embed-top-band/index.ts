import { AulaVideo, say } from "@beff/aula";
import { theme } from "../../examples/example-kit/index.ts";

export default AulaVideo({
  id: "embed-top-band",
  music: false,
  title: say`Embed Top Band`,
  theme,
  storyboard: `A test of the sound of \`embed\` in \`aula export\`: a WAV sound at 48 kHz with a tone at 16 kHz. The exported video must keep this tone.`,
  thumbnail: () => import("./thumbnail.ts"),
  chapters: [() => import("./a-high-tone.ts")],
});
