import { AulaChapter, paragraph, say } from "@beff/aula";

export default AulaChapter({
  id: "silent-paragraph",
  heading: say`Silent paragraph`,
  metaphor: "a sheet",
  camera: "off",
  timeline: () => [paragraph({}, {}), say`...`],
});
