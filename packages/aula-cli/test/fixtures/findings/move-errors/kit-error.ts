import { AulaChapter, paragraph, say, show } from "@beff/aula";

import { thing } from "./thing.ts";

export default AulaChapter({
  id: "kit-error",
  heading: say`Kit error`,
  metaphor: "a sheet",
  ambientMotion: "off",
  timeline: () => [
    paragraph({}, {}),
    say`Words.`,
    show`a thing``25%`((s) => {
      s.add(thing("colr"));
    }),
  ],
});
