import { AulaChapter, say } from "@beff/aula";

export default AulaChapter({
  id: "say-first",
  heading: "Say first",
  metaphor: "a sheet",
  ambientMotion: "off",
  timeline: () => [say`Words before the paragraph.`],
});
