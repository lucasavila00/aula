import { defineChapter, paragraph, say } from "@beff/aula";

export default defineChapter({
  heading: "Empty paragraph",
  metaphor: "a sheet",
  hold: "off",
  rows: () => [paragraph(), paragraph(), say`Words.`],
});
