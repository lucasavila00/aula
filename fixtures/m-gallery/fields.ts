import { m, AulaChapter, paragraph, say, show } from "@beff/aula";

/** A swirl around the origin. */
const swirl = ([x, y]: m.Point): m.Point => [-y - 0.3 * x, x - 0.3 * y];

export default AulaChapter({
  id: "fields",
  heading: say`Fields`,
  metaphor: "a swirl drawn as arrows and as lines.",
  ambientMotion: "off",
  timeline: () => {
    const arrows = m.ArrowVectorField(swirl, { xRange: [-2, 2, 0.5], yRange: [-1.5, 1.5, 0.5] }).moveTo([-3.6, -0.6]);
    const lines = m
      .StreamLines(swirl, { xRange: [-2, 2, 0.5], yRange: [-1.5, 1.5, 0.5], strokeWidth: 2 })
      .moveTo([1.2, -0.6]);
    const colors = m.RandomColorGenerator(42);
    const dots = m
      .VGroup(...Array.from({ length: 8 }, () => m.Dot(m.ORIGIN, { radius: 0.16, color: colors.next() })))
      .arrange(m.DOWN, { buff: 0.18 })
      .moveTo([5.6, -0.6]);
    const all = m.VGroup(arrows, lines, dots);
    return [
      paragraph(),
      say`One swirl as arrows and as stream lines, and eight colours from a seeded generator.`,
      show`a field of arrows, its stream lines and a column of seeded colours fade in``25%`((s) => {
        s.play(m.FadeIn(all));
      }),
    ];
  },
});
