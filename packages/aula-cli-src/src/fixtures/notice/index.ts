// A video with a notice (notice.test.ts): the band at the bottom edge, and content in it.
import { AulaVideo, say } from "@beff/aula";
import above from "./above.ts";
import inside from "./inside.ts";

export default AulaVideo({
  id: "notice",
  music: false,
  title: say`A video with a notice`,
  theme: { picture: { notice: "Confidential — do not share" } },
  chapters: [above, inside],
});
