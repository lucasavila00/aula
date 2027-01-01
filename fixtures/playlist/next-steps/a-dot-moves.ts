import { m, AulaChapter, say, show, paragraph } from "@beff/aula";

export default AulaChapter({
  id: "a-dot-moves",
  heading: say`A dot moves`,
  metaphor: "a dot",
  ambientMotion: "drift",
  timeline: () => [
    paragraph(),
    say`A dot moves to the right.`,
    show`a gold dot slides to the right``25%`((s) => {
      const dot = m.Dot([-2, 0], { radius: 0.3 }).setFill("#EBB24C");
      s.add(dot);
      s.play(dot.animate.shift([4, 0]));
    }),
  ],
});
