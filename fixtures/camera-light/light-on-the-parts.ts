import { m, AulaChapter, paragraph, say, show } from "@beff/aula";

// The golden frame camera-light: the light goes from the tank to the wheel with its label, and the text on the screen
// keeps its look.
export default AulaChapter({
  id: "light-on-the-parts",
  heading: say`The light on the parts`,
  metaphor: "a lamp over a table.",
  ambientMotion: "breathe",
  timeline: () => {
    const tank = m.Rectangle({ width: 2.4, height: 2.8 }).setFill(m.BLUE_E, { opacity: 1 }).shift([-4, 0.6]);
    const wheel = m.Star(5, { outerRadius: 1.1 }).setFill(m.RED, { opacity: 1 }).shift([1, 0.4]);
    const wheelLabel = m.Text("wheel", { fontSize: 36 }).nextTo(wheel, m.UP);
    const pipe = m.Line([-2.8, 0.2], [5.5, 0.2], { strokeWidth: 12 });
    const step = m.Text("step 1", { fontSize: 30 }).toCorner(m.UR);

    return [
      paragraph(),
      say`Water goes from a tank to a wheel.`,
      show`the picture fades in``25%`((s) => {
        s.addFixedInFrameMobjects(step);
        s.play(...[pipe, tank, wheel, wheelLabel, step].map((one) => m.FadeIn(one)));
      }),

      paragraph(),
      say`The tank is full of cold water.`,
      show`the light comes on the tank``50%`((s) => {
        s.play(s.camera.autoLight(tank));
      }),
      say`The wheel turns when the water reaches it.`,
      show`the light goes to the wheel``50%`((s) => {
        s.play(s.camera.autoLight([wheel, wheelLabel]), wheel.animate.rotate(m.PI / 5));
      }),
      say`Then all of the picture is important again.`,
      show`the light goes back``50%`((s) => {
        s.play(m.Restore(s.camera.light));
      }),
    ];
  },
});
