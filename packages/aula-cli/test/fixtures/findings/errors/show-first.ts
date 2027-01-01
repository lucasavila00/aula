import { AulaChapter, paragraph, say, show } from "@beff/aula";

export default AulaChapter({
  id: "show-first",
  heading: say`Show first`,
  metaphor: "a sheet",
  ambientMotion: "off",
  timeline: () => [paragraph({}, {}), show`the sheet appears``25%`(() => {}), say`A bank owns loans.`],
});
