import { AulaChapter, paragraph, pronounce, say } from "@beff/aula";

export default AulaChapter({
  id: "lead-pipes-and-gb",
  heading: "Pipes",
  metaphor: "a pipe",
  ambientMotion: "off",
  timeline: () => [
    paragraph({}, {}),
    say`The ${pronounce("lead pipes", { ipa: "ˈlɛd ˈpaɪps" })} and ${pronounce("GB", { ipa: "ˈɡɑd" })}.`,
  ],
});
