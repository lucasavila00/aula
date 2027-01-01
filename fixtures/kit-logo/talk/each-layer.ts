import { m, AulaChapter, paragraph, say, show } from "@beff/aula";

// The golden frame each-layer: in the fade at its end, a bar in screen space goes over a blurred part, a part with less
// light and the zoomed display, and keeps its look.
export default AulaChapter({
  id: "each-layer",
  heading: say`Each layer of a picture`,
  metaphor: "a label on a window.",
  ambientMotion: "breathe",
  timeline: () => {
    const tank = m.Rectangle({ width: 2.4, height: 2.8 }).setFill(m.BLUE_E, { opacity: 1 }).shift([-4.5, 0.2]);
    const wheel = m.Star(5, { outerRadius: 1.1 }).setFill(m.RED, { opacity: 1 }).shift([-0.6, 0.2]);
    const bar = m
      .Rectangle({ width: 12, height: 0.3 })
      .setFill(m.YELLOW, { opacity: 1 })
      .setStroke(m.WHITE, { width: 2 });

    return [
      paragraph(),
      say`A bar is over a tank and over a wheel.`,
      show`the picture fades in``25%`((s) => {
        s.addFixedInFrameMobjects(bar);
        s.play(...[tank, wheel, bar].map((one) => m.FadeIn(one)));
      }),

      paragraph(),
      say`A rectangle shows the wheel larger, below the bar.`,
      show`the zoomed display shows the wheel``25%`((s) => {
        s.zoomedDisplay.stretchToFitWidth(3.6).stretchToFitHeight(3).moveTo([4.2, 0.2]);
        s.zoomedCamera.frame.replace(s.zoomedDisplay, { stretch: true }).scale(0.5).moveTo([-0.6, 0.2]);
        s.activateZooming();
      }),
      say`Then look only at the wheel.`,
      show`the focus and the light go to the wheel``50%`((s) => {
        s.play(s.camera.autoFocus(wheel), s.camera.autoLight(wheel));
      }),
      say`The bar and the larger wheel do not change.`,
    ];
  },
});
