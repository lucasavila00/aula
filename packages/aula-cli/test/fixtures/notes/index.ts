// A project with words whose reading is not clear (notes.test.ts).
import { AulaVideo, m, say } from "@beff/aula";
import { theme } from "../errors/theme.ts";

export default AulaVideo({
  thumbnail: () => import("./thumbnail.ts"),
  id: "notes",
  music: false,
  title: say`Notes on Vello`,
  theme: m.mergeTheme(theme, { narration: { lexicon: { Lottie: { phonemes: { aula: "lˈɒti" } } } } }),
  chapters: [() => import("./words.ts"), () => import("./decided.ts")],
});
