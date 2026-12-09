import { defineProject } from "@beff/aula";
import { theme } from "../theme.ts";

export default defineProject({
  id: "bad",
  music: false,
  title: "Bad",
  theme,
  lexicon: { aula: { "two words": { say: "no" } } },
  chapters: [],
});
