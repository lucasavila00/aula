import { m, AulaChapter, paragraph, say, show } from "@beff/aula";

/** A unit square at `center`. */
const tile = (center: m.Point) => m.Square({ sideLength: 1 }).setFill(m.YELLOW, { opacity: 0.5 }).moveTo(center);

export default AulaChapter({
  id: "double-the-side",
  heading: say`Double the side`,
  metaphor: "a square tiled with unit squares.",
  camera: "push-in",
  timeline: () => {
    const first = tile([-0.5, 0.5]);
    const more = [tile([0.5, 0.5]), tile([-0.5, -0.5]), tile([0.5, -0.5])];
    const area = m.Text("area 1", { fontSize: 36 }).moveTo([0, -1.6]);

    return [
      paragraph({}, {}),
      say`A square with sides of one unit has an area of one.`,
      show`a yellow unit square fades in, with its area under it``25%`((s) => {
        s.play(m.FadeIn(first), m.FadeIn(area));
      }),

      paragraph({}, {}),
      say`Now double the length of each side.`,
      show`three more unit squares grow beside it, into a square of side two``25%`((s) => {
        s.play(...more.map((t) => m.GrowFromCenter(t)));
      }),
      say`The new square holds four unit squares, so its area is four.`,
      show`the area under the square changes from one to four``25%`((s) => {
        s.play(m.Transform(area, m.Text("area 4", { fontSize: 36 }).moveTo([0, -1.6])));
      }),
    ];
  },
});
