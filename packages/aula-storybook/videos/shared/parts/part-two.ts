import { AulaChapter, m, paragraph, say, show } from "@beff/aula";

export default AulaChapter({
  id: "part-two",
  heading: say`Part two`,
  metaphor: "a dot.",
  ambientMotion: "off",
  timeline: () => [
    paragraph(),
    say`The stories do not play this video.`,
    show`a dot fades in``25%`((s) => {
      s.play(m.FadeIn(m.Dot()));
    }),
  ],
});
