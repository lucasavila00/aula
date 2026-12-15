import { AulaChapter, m, paragraph, say, show } from "@beff/aula";
import { framed } from "./helpers/framed.ts";
import picture from "./pictures/p.png";

export const framedPicture = AulaChapter({
  id: "a-framed-picture",
  heading: say`A framed picture`,
  metaphor: "a frame on a wall.",
  camera: "off",
  timeline: () => [
    paragraph({}, {}),
    say`A framed picture shows.`,
    show`the picture fades in``25%`((s) => {
      s.play(m.FadeIn(framed(picture)));
    }),
  ],
});
