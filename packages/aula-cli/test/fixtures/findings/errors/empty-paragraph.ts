import { AulaChapter, paragraph, say } from "@beff/aula";

export default AulaChapter({
  id: "empty-paragraph",
  heading: "Empty paragraph",
  metaphor: "a sheet",
  ambientMotion: "off",
  timeline: () => [paragraph({}, {}), paragraph({}, {}), say`Words.`],
});
