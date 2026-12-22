// A project with words whose reading is not clear, and with a rule that finds an error.
import { AulaVideo, m, say } from "@beff/aula";
import { missingGlyph } from "../shared/missing-glyph.ts";
import { theme } from "../shared/theme.ts";

export default AulaVideo({
  thumbnail: () => import("./thumbnail.ts"),
  id: "notes",
  music: false,
  title: say`Notes on Vello`,
  theme: m.mergeTheme(theme, {
    narration: { lexicon: { Lottie: { phonemes: { aula: "lˈɒti" } } } },
    rules: { "test-missing-glyph": missingGlyph },
  }),
  chapters: [() => import("./words.ts"), () => import("./decided.ts")],
});
