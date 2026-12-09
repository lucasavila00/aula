import { AulaChapter, say } from "@beff/aula";

export default AulaChapter({
  id: "say-first",
  heading: "Say first",
  metaphor: "a sheet",
  camera: "off",
  rows: () => [say`Words before the paragraph.`],
});
