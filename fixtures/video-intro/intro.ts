import { m, AulaIntro, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";
import { kit } from "example-kit";

import { bank } from "./assets.ts";

export default AulaIntro({
  metaphor: "a bank as a full box that closes.",
  ambientMotion: "breathe",
  timeline: () => {
    const full = bank(kit.EQUITY);
    return [
      paragraph`a bank can close although it owns more than it owes.`({ sources: [] }),
      say`A bank can own more than it owes, and still close in one day.`,
      show`a full box fades in``50%`((s) => {
        s.play(m.FadeIn(full));
      }),
      say`This video follows one bank through that day, from the morning to the evening.`,
      show`the box gets small``50%`((s) => {
        s.play(full.animate.scale(0.5));
      }),
    ];
  },
});
