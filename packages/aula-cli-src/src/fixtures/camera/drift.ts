import { m, defineChapter, paragraph, say, show } from "@beff/aula";

export default defineChapter({
  id: "camera-drift",
  heading: "Camera drift",
  metaphor: "a square for drift",
  camera: "drift",
  rows: () => [
    paragraph(),
    say`A square comes in.`,
    show`a square fades in``25%`((s) => {
      s.play(m.FadeIn(m.Square({ sideLength: 1 })));
    }),
  ],
});
