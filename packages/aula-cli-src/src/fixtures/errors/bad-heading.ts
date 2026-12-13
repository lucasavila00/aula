import { AulaChapter, paragraph, pronounce, say } from "@beff/aula";

export default AulaChapter({
  id: "why-lead-pipes-and-gb-x",
  heading: say`Why ${pronounce("lead pipes", { say: "led pipes" })} and ${pronounce("GB", { phonemes: { aula: "ɡ/b" } })} ${pronounce("x", { say: "" })}`,
  metaphor: "a pipe",
  camera: "off",
  timeline: () => [paragraph({}, {}), say`Words.`],
});
