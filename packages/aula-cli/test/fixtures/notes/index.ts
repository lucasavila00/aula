// A project with words whose reading is not clear (notes.test.ts).
import { AulaVideo, m, say } from "@beff/aula";
import words from "./words.ts";
import decided from "./decided.ts";
import { theme } from "../errors/theme.ts";

export default AulaVideo({
  thumbnail: () => import("./thumbnail.ts"),
  id: "notes",
  music: false,
  title: say`Notes on Vello`,
  theme: m.mergeTheme(theme, { narration: { lexicon: { Lottie: { phonemes: { aula: "lˈɒti" } } } } }),
  chapters: [words, decided],
});
