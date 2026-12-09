import { defineChapter, say } from "@beff/aula";

export default defineChapter({
  id: "say-first",
  heading: "Say first",
  metaphor: "a sheet",
  camera: "off",
  rows: () => [say`Words before the paragraph.`],
});
