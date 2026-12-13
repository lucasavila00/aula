import { m, AulaChapter, paragraph, say, show } from "@beff/aula";
import badgeGif from "./pictures/badge.gif";
import diagramSvg from "./pictures/diagram.svg";
import photoJpg from "./pictures/photo.jpg";
import photoPng from "./pictures/photo.png";
import photoWebp from "./pictures/photo.webp";

export default AulaChapter({
  id: "pictures-in-a-scene",
  heading: say`Pictures in a scene`,
  metaphor: "a photo that moves like a shape.",
  camera: "drift",
  timeline: () => {
    const photo = m.Image(photoPng, { height: 2.4 }).shift(m.mul(m.LEFT, 3.2));
    const jpeg = m.Image(photoJpg, { height: 1.8 }).shift(m.mul(m.UP, 1.2));
    const webp = m.Image(photoWebp, { height: 1.8 }).shift(m.mul(m.DOWN, 1.6));
    const badge = m.Image(badgeGif, { height: 1.6 }).shift(m.add(m.mul(m.RIGHT, 4.6), m.mul(m.UP, 2)));
    const diagram = m.Image(diagramSvg, { height: 2.2 }).shift(m.add(m.mul(m.RIGHT, 3.2), m.DOWN));

    return [
      paragraph({}, {}),
      say`A picture is an object of the scene, like a shape.`,
      show`a PNG photo fades in on the left``25%`((s) => {
        s.play(m.FadeIn(photo));
      }),

      paragraph({}, {}),
      say`Like any shape, the picture moves, turns and scales.`,
      show`the photo moves up and turns a little``50%`((s) => {
        s.play(photo.animate.shift(m.mul(m.UP, 1.2)).rotate(m.PI / 12));
      }),

      paragraph({}, {}),
      say`A JPEG and a WebP file appear unchanged.`,
      show`a JPEG and a WebP picture fade in``50%`((s) => {
        s.play(m.FadeIn(jpeg), m.FadeIn(webp));
      }),

      paragraph({}, {}),
      say`A GIF shows its first frame. A picture can also come from an SVG.`,
      show`a GIF badge and an SVG diagram fade in on the right``50%`((s) => {
        s.play(m.FadeIn(badge), m.FadeIn(diagram));
      }),
    ];
  },
});
