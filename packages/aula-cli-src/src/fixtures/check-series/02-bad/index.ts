import { defineProject } from "@beff/aula";
import { theme } from "../theme.ts";

export default defineProject({
  id: "bad",
  music: false,
  title: "Bad",
  theme,
  lexicon: { "two words": { say: "no" } },
  chapters: [],
});
