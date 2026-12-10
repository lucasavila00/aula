// A project with words whose reading is not clear (notes.test.ts).
import { AulaVideo, say } from "@beff/aula";
import words from "./words.ts";
import decided from "./decided.ts";
import { theme } from "../errors/theme.ts";

export default AulaVideo({
  id: "notes",
  music: false,
  title: say`Notes on Vello`,
  theme,
  lexicon: { Lottie: { phonemes: { aula: "lˈɒti" } } },
  chapters: [words, decided],
});
