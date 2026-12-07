import { defineProject } from "@beff/aula";
import { theme } from "../theme.ts";

export default defineProject({
  music: false,
  title: "Wip",
  theme,
  draft: true,
  lexicon: { "also bad": { say: "no" } },
  chapters: [],
});
