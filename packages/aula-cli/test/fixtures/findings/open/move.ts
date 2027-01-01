import { AulaChapter, paragraph, say, show } from "@beff/aula";

export default AulaChapter({
  id: "move",
  heading: say`Move`,
  metaphor: "a sheet",
  ambientMotion: "off",
  timeline: () => [paragraph({}, {}), say`Words.`, show`a square fades in``25%`],
});
