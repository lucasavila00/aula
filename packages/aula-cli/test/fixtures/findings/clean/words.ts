import { AulaChapter, paragraph, say } from "@beff/aula";

export default AulaChapter({
  id: "words",
  heading: say`Words`,
  metaphor: "a sheet",
  camera: "off",
  timeline: () => [paragraph({}, {}), say`Words.`],
});
