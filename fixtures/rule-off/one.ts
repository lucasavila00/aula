import { AulaChapter, m, paragraph, say, show } from "@beff/aula";

export default AulaChapter({
  id: "one",
  heading: say`One`,
  metaphor: "a square",
  ambientMotion: "off",
  timeline: () => [
    paragraph(),
    say`A square appears on the screen.`,
    show`a square fades in``100%`((s) => {
      s.play(m.FadeIn(m.Square(), { runTime: 0.1 }));
    }),
  ],
});
