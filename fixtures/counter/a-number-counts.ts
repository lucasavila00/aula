import { m, AulaChapter, say, show, paragraph } from "@beff/aula";

// A number that counts in a move is one text: it stays on screen while its value changes.
export default AulaChapter({
  id: "a-number-counts",
  heading: say`A number counts`,
  metaphor: "a counter",
  ambientMotion: "off",
  timeline: () => {
    const count = m.DecimalNumber(1, { numDecimalPlaces: 0, fontSize: 96 }).moveTo([-2, 0]);
    const tracker = m.ValueTracker(10);
    const tally = m.DecimalNumber(10, { numDecimalPlaces: 0, fontSize: 96 }).moveTo([2, 0]);
    tally.addUpdater((d) => d.setValue(tracker.getValue()));
    return [
      paragraph(),
      say`A number counts from one to nine.`,
      show`the number counts``100%`((s) => {
        s.play(m.FadeIn(count));
        s.play(m.ChangeDecimalToValue(count, 9));
      }),
      say`A second number follows a tracker from ten to forty.`,
      show`the tally counts``100%`((s) => {
        s.play(m.FadeIn(tally));
        s.play(tracker.animate.setValue(40));
      }),
    ];
  },
});
