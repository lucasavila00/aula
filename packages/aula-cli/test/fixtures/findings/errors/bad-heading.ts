import { AulaChapter, paragraph, pronounce, say } from "@beff/aula";

export default AulaChapter({
  id: "why-lead-pipes-and-gb",
  heading: say`Why ${pronounce("lead pipes", { ipa: "ˈlɛd ˈpaɪps" })} and ${pronounce("GB", { ipa: "ˈɡɑd" })}`,
  metaphor: "a pipe",
  ambientMotion: "off",
  timeline: () => [paragraph({}, {}), say`Words.`],
});
