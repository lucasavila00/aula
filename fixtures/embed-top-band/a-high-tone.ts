import { m, AulaChapter, embed, paragraph, say, show } from "@beff/aula";
import tone from "./samples/tone-16k.wav";

export default AulaChapter({
  id: "a-high-tone",
  heading: say`A high tone`,
  metaphor: "a square that waits while a high tone plays.",
  ambientMotion: "off",
  timeline: () => {
    const square = m.Square({ sideLength: 1.5 }).setFill(m.YELLOW, { opacity: 0.5 });

    return [
      paragraph(),
      say`Here is a yellow square.`,
      show`a yellow square fades in at the centre``25%`((s) => {
        s.play(m.FadeIn(square));
      }),
      say`A high tone plays now.`,
      embed`the square stays while a high tone plays`(tone),
      say`The tone is over.`,
    ];
  },
});
