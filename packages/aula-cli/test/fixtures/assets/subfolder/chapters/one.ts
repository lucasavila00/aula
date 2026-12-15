import { AulaChapter, embed, m, paragraph, say, show } from "@beff/aula";
import clip from "./clip.mp4";
import shot from "./shot.png";

export default AulaChapter({
  id: "a-subfolder",
  heading: say`A subfolder`,
  metaphor: "a drawer in a desk.",
  camera: "off",
  timeline: () => [
    paragraph({}, {}),
    say`A picture of this folder shows.`,
    show`the shot fades in``25%`((s) => {
      s.play(m.FadeIn(m.Image(shot, { height: 2 })));
    }),
    say`Then a clip of this folder plays.`,
    embed`a clip of this folder`(clip),
  ],
});
