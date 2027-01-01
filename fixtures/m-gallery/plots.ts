import { m, AulaChapter, paragraph, say, show } from "@beff/aula";

export default AulaChapter({
  id: "plots",
  heading: say`Plots`,
  metaphor: "curves on a grid.",
  ambientMotion: "off",
  timeline: () => {
    const plane = m
      .NumberPlane({ xRange: [-3, 3, 1], yRange: [-2, 2, 1], xLength: 5, yLength: 3.4 })
      .moveTo([-3.4, -0.5]);
    const implicit = m
      .ImplicitFunction((x, y) => x * x * x - 2 * x + 1 - y * y, {
        xRange: [-2.5, 2.5],
        yRange: [-2, 2],
        color: m.YELLOW,
      })
      .scale(5 / 6)
      .moveTo(plane.c2p(0, 0));
    const axes = m.Axes({ xRange: [0, 6, 1], yRange: [-1.5, 1.5, 0.5], xLength: 5, yLength: 3.4 }).moveTo([3.4, -0.5]);
    const wave = axes.plot((x) => Math.sin(x) * Math.exp(-x / 6), { color: m.BLUE });
    const parabola = axes.plot((x) => (x - 3) ** 2 / 6 - 1, { xRange: [0.5, 5.5], color: m.RED });
    const all = m.VGroup(plane, implicit, axes, wave, parabola);
    return [
      paragraph(),
      say`An implicit curve on a number plane, and two plots on axes.`,
      show`a number plane with an implicit curve and axes with two plots fade in``25%`((s) => {
        s.play(m.FadeIn(all));
      }),
    ];
  },
});
