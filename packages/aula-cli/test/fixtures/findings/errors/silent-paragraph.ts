import { AulaChapter, paragraph, say } from "@beff/aula";

export default AulaChapter({
  id: "silent-paragraph",
  heading: "Silent paragraph",
  metaphor: "a sheet",
  ambientMotion: "off",
  timeline: () => [paragraph({}, {}), say`...`, paragraph({}, {}), say`Ca2+ goes in.`],
});
