import { m, AulaChapter, paragraph, pronounce, say, show } from "@beff/aula";

export default AulaChapter({
  id: "decided",
  heading: say`Decided`,
  metaphor: "a circle",
  camera: "off",
  timeline: () => [
    paragraph({}, {}),
    // `pronounce` decides the two words, so they have no note here. `vello` has one.
    say`${pronounce("Manim", { say: "man im" })} draws the ${pronounce("sin", { say: "sine" })} with vello.`,
    show`a circle fades in``25%`((s) => {
      s.play(m.FadeIn(m.Circle({ radius: 1 })));
    }),
  ],
});
