import { AulaChapter, m, paragraph, say, show } from "@beff/aula";

export default AulaChapter({
  id: "one",
  heading: say`One`,
  metaphor: "a square",
  camera: "off",
  timeline: () => [
    paragraph({}, {}),
    say`A square appears.`,
    show`a square fades in``25%`((s) => s.play(m.FadeIn(m.Square()))),
  ],
});
