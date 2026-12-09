import { m, defineChapter, paragraph, pronounce, say, show } from "@beff/aula";

export default defineChapter({
  id: "decided",
  heading: "Decided",
  metaphor: "a circle",
  camera: "off",
  rows: () => [
    paragraph(),
    // `pronounce` decides the two words, so they have no note here. `vello` has one.
    say`${pronounce("Manim", { aula: { say: "man im" }, phonon: { say: "man im" } })} draws the ${pronounce("sin", { aula: { say: "sine" }, phonon: { say: "sine" } })} with vello.`,
    show`a circle fades in``25%`((s) => {
      s.play(m.FadeIn(m.Circle({ radius: 1 })));
    }),
  ],
});
