import { defineChapter, say } from "@beff/aula";

export default defineChapter({
  heading: "Say first",
  metaphor: "a sheet",
  hold: "off",
  rows: () => [say`Words before the paragraph.`],
});
