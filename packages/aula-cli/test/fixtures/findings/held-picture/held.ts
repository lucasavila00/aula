import { m, AulaChapter, paragraph, say, show } from "@beff/aula";

export default AulaChapter({
  id: "held-picture",
  heading: say`Held picture`,
  metaphor: "a square",
  ambientMotion: "off",
  timeline: () => [
    paragraph({}, {}),
    // 10 written words: 4 s at 2.5 words a second. The narrator says "Node.js" as three words
    // and "1,024" as four, and its clock gives the seconds.
    say`Node.js reads 1,024 GPU rows.`,
    show`a square fades in``25%`((s) => {
      s.play(m.FadeIn(m.Square({ sideLength: 1 })));
    }),
    say`Node.js reads 1,024 GPU rows.`,
  ],
});
