import { defineProject } from "@beff/aula";
import { theme } from "../theme.ts";

export default defineProject({
  id: "wip",
  music: false,
  title: "Wip",
  theme,
  draft: true,
  lexicon: { aula: { "also bad": { say: "no" } } },
  chapters: [],
});
