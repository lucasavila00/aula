import { AulaChapter, paragraph, say } from "@beff/aula";

export default AulaChapter({
  id: "empty-paragraph",
  heading: say`Empty paragraph`,
  metaphor: "a sheet",
  camera: "off",
  rows: () => [paragraph(), paragraph(), say`Words.`],
});
