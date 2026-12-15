import { m, AulaChapter, paragraph, say, show } from "@beff/aula";

/** A column of `n` short white lines at `x`. */
const column = (n: number, x: number) =>
  m.VGroup(
    ...Array.from({ length: n }, (_, k) => {
      const y = 3 - (6 * k) / n;
      return m.Line([x, y], [x + 0.6, y]).setStroke("#FFFFFF", { width: 2 });
    }),
  );

/** One polyline of 600 points: a wave across the frame. */
const wave = () =>
  m
    .VMobject()
    .setPointsAsCorners(
      Array.from({ length: 600 }, (_, k): [number, number] => {
        const x = -6 + (12 * k) / 599;
        return [x, 1.5 * Math.sin(x * 1.7)];
      }),
    )
    .setStroke("#EBB24C", { width: 3 });

export default AulaChapter({
  id: "lines-into-a-wave",
  heading: say`Lines into a wave`,
  metaphor: "a column of lines",
  camera: "off",
  timeline: () => {
    const white = column(301, -4);
    return [
      paragraph({}, {}),
      say`Three hundred short lines stand in a column on the left. Then they all bend and run together into one long wave, from the left edge to the right edge.`,
      show`the lines become one wave``6s`((s) => {
        s.add(white);
        s.play(m.ReplacementTransform(white, wave()));
      }),
      say`Then the same lines come back, and they close up into a shorter column on the right.`,
      show`the lines become a shorter column``3s`((s) => {
        s.clear();
        s.add(white);
        s.play(m.ReplacementTransform(white, column(257, 2)));
      }),
    ];
  },
});
