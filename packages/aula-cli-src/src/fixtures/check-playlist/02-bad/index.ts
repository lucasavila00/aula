import { defineProject } from "@beff/aula";
import { theme } from "../theme.ts";

export default defineProject({
  title: "Bad",
  theme,
  lexicon: { "two words": { say: "no" } },
  chapters: [],
});
