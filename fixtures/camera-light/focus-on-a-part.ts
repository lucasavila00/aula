import { m, AulaChapter, paragraph, say, show } from "@beff/aula";

// The golden frames camera-focus (only the focus) and camera-focus-light (the focus with the light).
export default AulaChapter({
  id: "focus-on-a-part",
  heading: say`The focus on a part`,
  metaphor: "a camera that looks at one thing.",
  ambientMotion: "breathe",
  timeline: () => {
    const tank = m.Rectangle({ width: 2.4, height: 2.8 }).setFill(m.BLUE_E, { opacity: 1 }).shift([-4, 0.6]);
    const tankLabel = m.Text("tank", { fontSize: 36 }).nextTo(tank, m.UP);
    const wheel = m.Star(5, { outerRadius: 1.1 }).setFill(m.RED, { opacity: 1 }).shift([1, 0.4]);
    const pipe = m.Line([-2.8, 0.2], [5.5, 0.2], { strokeWidth: 12 });
    const curve = m.Circle({ radius: 0.8 }).setStroke(m.GREEN, { width: 2 }).shift([4.5, 2]);
    const step = m.Text("step 2", { fontSize: 30 }).toCorner(m.UR);

    return [
      paragraph(),
      say`Water goes from a tank to a wheel.`,
      show`the picture fades in``25%`((s) => {
        s.addFixedInFrameMobjects(step);
        s.play(...[pipe, tank, tankLabel, wheel, curve, step].map((one) => m.FadeIn(one)));
      }),

      paragraph(),
      say`Look only at the wheel.`,
      show`the focus goes to the wheel``50%`((s) => {
        s.play(s.camera.autoFocus(wheel));
      }),
      say`The rest of the picture is not important now.`,
      show`the light comes on the wheel too``50%`((s) => {
        s.play(s.camera.autoLight(wheel));
      }),
      say`Then all of the picture is important again.`,
      show`the focus and the light go back``50%`((s) => {
        s.play(m.Restore(s.camera.focus), m.Restore(s.camera.light));
      }),
    ];
  },
});
