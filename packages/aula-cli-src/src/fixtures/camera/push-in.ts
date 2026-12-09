import { m, defineChapter, paragraph, say, show } from "@beff/aula";

export default defineChapter({
  id: "camera-push-in",
  heading: "Camera push-in",
  metaphor: "a square for push-in",
  camera: "push-in",
  rows: () => [
    paragraph(),
    say`A square comes in.`,
    show`a square fades in``25%`((s) => {
      s.play(m.FadeIn(m.Square({ sideLength: 1 })));
    }),
  ],
});
