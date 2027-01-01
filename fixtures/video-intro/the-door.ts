import { m, AulaChapter, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";
import { kit } from "example-kit";

import { bank } from "./assets.ts";

export default AulaChapter({
  id: "the-door",
  heading: say`The door`,
  metaphor: "the bank as a box.",
  ambientMotion: "breathe",
  timeline: () => [
    paragraph`the bank closes.`({ sources: [] }),
    say`In the evening, the door of the bank is closed.`,
    show`the box fades in``25%`((s) => {
      s.play(m.FadeIn(bank(kit.EQUITY)));
    }),
  ],
});
