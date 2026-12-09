// A project with words whose reading is not clear (notes.test.ts).
import { defineProject } from "@beff/aula";
import words from "./words.ts";
import decided from "./decided.ts";
import { theme } from "../errors/theme.ts";

export default defineProject({
  id: "notes",
  music: false,
  title: "Notes on Vello",
  theme,
  lexicon: { aula: { Lottie: { phonemes: "lˈɒti" } } },
  chapters: [words, decided],
});
