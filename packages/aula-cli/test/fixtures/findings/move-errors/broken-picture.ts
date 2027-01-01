import { m, AulaChapter, paragraph, say, show } from "@beff/aula";

import broken from "./broken.png";

export default AulaChapter({
  id: "broken-picture",
  heading: say`Broken picture`,
  metaphor: "a sheet",
  ambientMotion: "off",
  timeline: () => [
    paragraph({}, {}),
    say`Words.`,
    show`a picture that is not a PNG``25%`((s) => {
      s.add(m.Image(broken));
    }),
  ],
});
