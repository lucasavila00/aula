import { AulaChapter, paragraph, pronounce, say } from "@beff/aula";

export default AulaChapter({
  id: "why-lead-pipes-and-gb",
  heading: say`Why ${pronounce("lead pipes", { say: "led pipes" })} and ${pronounce("GB", { say: " " })}`,
  metaphor: "a pipe",
  ambientMotion: "off",
  timeline: () => [paragraph({}, {}), say`Words.`],
});
