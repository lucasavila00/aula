import { m, AulaChapter, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";
import { kit } from "example-kit";

import { bank } from "./assets.ts";

export default AulaChapter({
  id: "the-vault",
  heading: say`The vault`,
  metaphor: "the bank as a box.",
  ambientMotion: "breathe",
  timeline: () => [
    paragraph`the bank owns loans.`({ sources: [] }),
    say`In the morning, the bank owns more than it owes.`,
    show`the box fades in``25%`((s) => {
      s.play(m.FadeIn(bank(kit.EQUITY)));
    }),
  ],
});
