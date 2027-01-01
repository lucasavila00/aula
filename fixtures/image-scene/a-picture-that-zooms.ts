import { m, AulaChapter, paragraph, say, show } from "@beff/aula";
import logo from "./pictures/logo.svg";

// The pictures of the golden frames of #896: an SVG at its own size in the half-size frame of the
// golden frames (4/3 units high: 40 pixels), and the same SVG that zooms to 4 times that size in
// 2 seconds, with the ambient motion "breathe".
export default AulaChapter({
  id: "a-picture-that-zooms",
  heading: say`A picture that zooms`,
  metaphor: "a magnifying glass over a logo.",
  ambientMotion: "breathe",
  timeline: () => {
    const still = m.Image(logo, { height: 4 / 3 }).shift(m.mul(m.LEFT, 4.6));
    const zoomed = m.Image(logo, { height: 4 / 3 }).shift(m.mul(m.RIGHT, 1.4));

    return [
      paragraph(),
      say`Two copies of one logo appear.`,
      show`two small logos fade in``25%`((s) => {
        s.play(m.FadeIn(still), m.FadeIn(zoomed));
      }),

      paragraph(),
      say`The copy on the right grows to four times its size, and stays sharp.`,
      show`the right logo grows four times in two seconds``50%`((s) => {
        s.play(zoomed.animate.scale(4), { runTime: 2 });
      }),
    ];
  },
});
