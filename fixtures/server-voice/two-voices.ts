import { m, AulaChapter, paragraph, pronounce, say, show } from "@beff/aula";

/** A bar of `width` units, from the left edge of the frame. */
const bar = (width: number) =>
  m
    .Rectangle({ width, height: 0.6 })
    .setFill(m.BLUE, { opacity: 0.8 })
    .setStroke(m.WHITE, { width: 0 })
    .moveTo([width / 2 - 3, 0]);

export default AulaChapter({
  id: "a-voice-of-a-speech-server",
  heading: say`A voice of a speech server`,
  metaphor: "a bar that grows with the words.",
  ambientMotion: "off",
  timeline: () => {
    const short = bar(1);
    const long = bar(6);

    return [
      paragraph(),
      say`This narrator comes from another server, and reads one sentence at a time.`,
      show`a short blue bar fades in``25%`((s) => {
        s.play(m.FadeIn(short));
      }),
      say`It says ${pronounce("GB", { ipa: "ˈɡɪɡəˌbaɪts" })} with the sounds that it gets, and aula gives each word its time.`,
      show`the bar grows to the full width``50%`((s) => {
        s.play(m.Transform(short, long));
      }),
    ];
  },
});
