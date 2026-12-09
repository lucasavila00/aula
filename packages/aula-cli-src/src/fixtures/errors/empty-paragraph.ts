import { defineChapter, paragraph, say } from "@beff/aula";

export default defineChapter({
  id: "empty-paragraph",
  heading: "Empty paragraph",
  metaphor: "a sheet",
  camera: "off",
  rows: () => [paragraph(), paragraph(), say`Words.`],
});
