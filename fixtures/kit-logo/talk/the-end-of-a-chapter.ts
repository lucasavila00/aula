import { m, AulaChapter, paragraph, say, show } from "@beff/aula";

// The chapter after the-logo.ts, which then ends with a fade: the golden frame end-fade is in it.
export default AulaChapter({
  id: "the-end-of-a-chapter",
  heading: say`The end of a chapter`,
  metaphor: "a page that turns under a stamp.",
  ambientMotion: "off",
  timeline: () => [
    paragraph(),
    say`The text of a chapter fades out, and the logo stays.`,
    show`a square fades in``25%`((s) => {
      s.play(m.FadeIn(m.Square()));
    }),
  ],
});
