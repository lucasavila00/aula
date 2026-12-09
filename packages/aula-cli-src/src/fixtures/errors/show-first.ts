import { defineChapter, paragraph, say, show } from "@beff/aula";

export default defineChapter({
  id: "show-first",
  heading: "Show first",
  metaphor: "a sheet",
  camera: "off",
  rows: () => [paragraph(), show`the sheet appears``25%`(() => {}), say`A bank owns loans.`],
});
