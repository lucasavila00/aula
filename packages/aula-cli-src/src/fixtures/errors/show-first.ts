import { defineChapter, paragraph, say, show } from "@beff/aula";

export default defineChapter({
  heading: "Show first",
  metaphor: "a sheet",
  rows: () => [paragraph(), show`the sheet appears``25%`(() => {}), say`A bank owns loans.`],
});
