import { m, AulaChapter, paragraph, say, show } from "@beff/aula";
import logo from "./pictures/logo.svg";

// The golden frame zoomed-camera: the zoomed display has a picture file, a shape that its edge cuts, a text and a stroke, each a
// second time and larger, and the camera is close.
export default AulaChapter({
  id: "zoomed-camera-on-a-part",
  heading: say`Zoom on a small part`,
  metaphor: "a magnifying glass over a map.",
  ambientMotion: "breathe",
  timeline: () => {
    const map = m.Rectangle({ width: 7, height: 4 }).setFill(m.BLUE_E, { opacity: 1 }).shift([-1.6, 0.6]);
    const picture = m.Image(logo, { height: 0.5 }).shift([-3.2, 0.9]);
    const cut = m.Circle({ radius: 0.4 }).setFill(m.RED, { opacity: 1 }).shift([-2.4, 0.2]);
    const label = m.Text("valve", { fontSize: 26 }).shift([-3.4, 0.3]);

    return [
      paragraph(),
      say`A map has a small part with a label.`,
      show`the map fades in``25%`((s) => {
        s.play(...[map, picture, cut, label].map((one) => m.FadeIn(one)));
      }),

      paragraph(),
      say`A rectangle shows this part larger, next to the map.`,
      show`the zoomed display shows the part larger``50%`((s) => {
        s.zoomedDisplay.stretchToFitWidth(3.2).stretchToFitHeight(2.4).toCorner(m.UR, { buff: 0.8 });
        s.zoomedCamera.frame.replace(s.zoomedDisplay, { stretch: true }).scale(0.5625).moveTo([-3, 0.6]);
        s.activateZooming({ animate: true });
      }),

      paragraph(),
      say`Then the camera goes a little closer to the two.`,
      show`the camera goes closer``50%`((s) => {
        s.play(s.camera.frame.animate.scale(0.9).shift([0.2, 0.3]));
      }),
    ];
  },
});
