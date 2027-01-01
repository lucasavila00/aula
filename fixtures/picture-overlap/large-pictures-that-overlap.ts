import { m, AulaChapter, paragraph, say, show } from "@beff/aula";
import diagram from "./pictures/diagram.svg";
import logo from "./pictures/logo.svg";

// The pictures of the golden frame picture-overlap: the ambient motion "breathe" zooms, so the player blends two mip levels of
// each picture. Together their boxes are larger than the frame. One is turned, two are partly outside the frame, and a
// circle is between two of them.
export default AulaChapter({
  id: "large-pictures-that-overlap",
  heading: say`Large pictures that overlap`,
  metaphor: "a heap of photos on a table.",
  ambientMotion: "breathe",
  timeline: () => {
    const outside = m.Image(diagram, { height: 4.6 }).shift([-5.4, -1.8]);
    const turned = m
      .Image(diagram, { height: 3.8 })
      .rotate(m.PI / 7)
      .shift([-0.6, 0.4]);
    const circle = m.Circle({ radius: 1.2 }).setFill(m.RED).shift([1.4, 0.6]);
    const small = m.Image(logo, { height: 1.8 }).shift([1.6, -0.6]);
    const corner = m.Image(logo, { height: 3.4 }).shift([5.2, 2.4]);
    const low = m.Image(diagram, { height: 4.2 }).shift([3.8, -2]).setOpacity(0.7);

    return [
      paragraph(),
      say`Six large pictures lie on top of each other.`,
      show`large pictures fade in, one over the other``25%`((s) => {
        s.play(...[outside, turned, circle, small, corner, low].map((one) => m.FadeIn(one)));
      }),

      paragraph(),
      say`The camera comes slowly nearer, and each picture stays in its place.`,
      show`the turned picture moves a little to the left``50%`((s) => {
        s.play(turned.animate.shift(m.mul(m.LEFT, 0.4)));
      }),
    ];
  },
});
