import { m, defineChapter, paragraph, say, show } from "@beff/aula";

export default defineChapter({
  id: "camera-off",
  heading: "Camera off",
  metaphor: "a square for off",
  camera: "off",
  rows: () => [
    paragraph(),
    say`A square comes in.`,
    show`a square fades in``25%`((s) => {
      s.play(m.FadeIn(m.Square({ sideLength: 1 })));
    }),
  ],
});
