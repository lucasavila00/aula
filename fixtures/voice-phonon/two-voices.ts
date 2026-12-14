import { m, AulaChapter, paragraph, pronounce, say, show } from "@beff/aula";

/** A bar of `width` units, from the left edge of the frame. */
const bar = (width: number) =>
  m
    .Rectangle({ width, height: 0.6 })
    .setFill(m.BLUE, { opacity: 0.8 })
    .setStroke(m.WHITE, { width: 0 })
    .moveTo([width / 2 - 3, 0]);

export default AulaChapter({
  id: "a-voice-that-reads-text",
  heading: say`A voice that reads text`,
  metaphor: "a bar that grows with the words.",
  camera: "off",
  timeline: () => {
    const short = bar(1);
    const long = bar(6);

    return [
      paragraph({}, {}),
      say`This narrator reads the words of each sentence, not their sounds.`,
      show`a short blue bar fades in``25%`((s) => {
        s.play(m.FadeIn(short));
      }),
      say`It says ${pronounce("GB", { say: "gigabytes", phonemes: { aula: "ɡˈɪɡəbˌIts" } })} as words, and aula gives each word its time.`,
      show`the bar grows to the full width``50%`((s) => {
        s.play(m.Transform(short, long));
      }),
    ];
  },
});
