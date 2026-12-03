import { defineChapter, paragraph, pronounce, say } from "@beff/aula";

export default defineChapter({
  heading: say`Why ${pronounce("lead pipes", { say: "led pipes" })} and ${pronounce("GB", { phonemes: "ɡ/b" })} ${pronounce("x", { say: "" })}`,
  metaphor: "a pipe",
  rows: () => [paragraph(), say`Words.`],
});
