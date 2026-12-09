import { m, defineChapter, say, show, paragraph } from "@beff/aula";

export default defineChapter({
  id: "a-dot-moves",
  heading: "A dot moves",
  metaphor: "a dot",
  camera: "drift",
  rows: () => [
    paragraph(),
    say`A dot moves to the right.`,
    show`a gold dot slides to the right``25%`((s) => {
      const dot = m.Dot([-2, 0], { radius: 0.3 }).setFill("#EBB24C");
      s.add(dot);
      s.play(dot.animate.shift([4, 0]));
    }),
  ],
});
