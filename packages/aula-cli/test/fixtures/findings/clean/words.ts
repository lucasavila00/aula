import { AulaChapter, paragraph, say } from "@beff/aula";

export default AulaChapter({
  id: "words",
  heading: "Words",
  metaphor: "a sheet",
  ambientMotion: "off",
  timeline: () => [paragraph({}, {}), say`Words.`],
});
