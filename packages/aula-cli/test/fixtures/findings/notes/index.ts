// A project with words whose reading is not clear, and with a rule that finds an error.
import { AulaVideo, say } from "@beff/aula";
import { missingGlyph } from "../shared/missing-glyph.ts";

export default AulaVideo({
  thumbnail: () => import("./thumbnail.ts"),
  id: "notes",
  music: false,
  title: say`Notes on Vello`,
  theme: {
    narration: { lexicon: { Lottie: { say: "lotty" } } },
    rules: { "test-missing-glyph": missingGlyph },
  },
  chapters: [() => import("./words.ts"), () => import("./decided.ts")],
});
