import { AulaVideo, m, say } from "@beff/aula";
import { theme } from "example-kit";
import aHighTone from "./a-high-tone.ts";

export default AulaVideo({
  id: "embed-top-band",
  music: false,
  title: say`Embed Top Band`,
  theme,
  storyboard: `A test of the sound of \`embed\` in \`aula export\`: a WAV sound at 48 kHz with a tone at 16 kHz. The exported video must keep this tone.`,
  thumbnail: (theme) => m.Annulus({ innerRadius: 1, outerRadius: 2, color: theme.picture.accent }),
  chapters: [aHighTone],
});
