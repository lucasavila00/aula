import { m, AulaChapter, paragraph, pronounce, say, show } from "@beff/aula";

export default AulaChapter({
  id: "decided",
  heading: say`Decided`,
  metaphor: "a text",
  ambientMotion: "off",
  timeline: () => [
    paragraph({}, {}),
    // `pronounce` decides the two words, so they have no warning here.
    say`${pronounce("Manim", { ipa: "ˈmæn ˈɪm" })} draws the ${pronounce("sin", { ipa: "ˈsaɪn" })} with vello.`,
    show`a text fades in``25%`((s) => {
      s.play(m.FadeIn(m.Text("ok 日本")));
    }),
  ],
});
