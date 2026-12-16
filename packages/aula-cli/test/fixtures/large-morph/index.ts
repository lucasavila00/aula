// A project whose chapter changes 301 lines into one polyline of 600 points over a long say
// (#861), then changes the same lines into 257 lines (large-morph.test.ts).
import { AulaVideo, m, say } from "@beff/aula";
import { theme } from "../errors/theme.ts";
import lines from "./lines.ts";

export default AulaVideo({
  thumbnail: () => m.Circle(),
  id: "large-morph",
  music: false,
  title: say`Large morph`,
  theme,
  chapters: [lines],
});
