import { defineChapter, paragraph, pronounce, say } from "@beff/aula";

export default defineChapter({
  id: "why-lead-pipes-and-gb-x",
  heading: say`Why ${pronounce("lead pipes", { say: "led pipes" })} and ${pronounce("GB", { phonemes: "ɡ/b" })} ${pronounce("x", { say: "" })}`,
  metaphor: "a pipe",
  camera: "off",
  rows: () => [paragraph(), say`Words.`],
});
