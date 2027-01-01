import { m, AulaChapter, paragraph, say, show } from "@beff/aula";

import clip from "./clip.mp4";

export default AulaChapter({
  id: "not-a-picture",
  heading: say`Not a picture`,
  metaphor: "a sheet",
  ambientMotion: "off",
  timeline: () => [
    paragraph({}, {}),
    say`Words.`,
    show`a clip as a picture``25%`((s) => {
      s.add(m.Image(clip));
    }),
  ],
});
