import { AulaChapter, m, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";

import { SOUND, comeOut, goAround, panel, speaker, time, voice } from "./assets.ts";

const CHAPTERS = "../../packages/aula-method/reference/chapters.md";
const CLOCKS = "../../docs/adr/59-speech-is-one-sentence.md";

export default AulaChapter({
  id: "the-voice-is-the-clock",
  heading: say`The voice is the clock`,
  metaphor: "the voice as a row of green bars from left to right, with a white line that runs over it as the time.",
  camera: "drift",
  timeline: () => {
    const start = 0.9;
    // The Moon goes this part of its way with the words, and the rest in the wait.
    const withWords = 3.6;
    const y = -1.15;
    const picture = panel(4.9, "finished", start).moveTo([0.4, 1.15]);
    const loud = speaker(0.9).moveTo([-6.1, y]);
    // Each group of bars is one sentence. The gap before the third one is the wait.
    const group = (left: number, right: number) => voice(right - left, 0.95, true).moveTo([(left + right) / 2, y]);
    const first = group(-5, -2);
    const second = group(-1.4, 1.6);
    const third = group(3.4, 6);
    const line = time(1.3).moveTo([-5, y]);
    // The predicted time of each sentence: a flat line with two ends, in the place of its bars.
    const spans: [number, number][] = [
      [-5, -2],
      [-1.4, 1.6],
      [3.4, 6],
    ];
    const green = (from: m.Point, to: m.Point) => m.Line(from, to).setStroke(SOUND, { width: 5 });
    const flats = spans.map(([left, right]) => green([left, y], [right, y]));
    const ends = spans.map(([left, right]) => [left, right].map((x) => green([x, y - 0.3], [x, y + 0.3])));
    const heard = m.VGroup(group(-5, -1.9), group(-1.3, 1.8), group(3.5, 6.4));

    return [
      paragraph`each picture starts to move with its words.`({ sources: [CHAPTERS, CLOCKS] }),
      say`The voice sets the time of every picture.`,
      show`the speaker appears at the left, and two groups of green bars, one for each sentence, come out of it to the right; a finished panel fades in above them``60%`(
        (s) => {
          s.play(m.FadeIn(loud), m.FadeIn(picture), { runTime: 0.8 });
          s.play(comeOut(first, loud), comeOut(second, loud), { runTime: 1.2 });
        },
      ),
      say`A picture starts to move when its words start.`,
      show`a white line runs over the bars from left to right; at the start of the second group, the Moon starts to go around the Earth``100%`(
        (s) => {
          s.play(m.FadeIn(line), { runTime: 0.5 });
          s.play(line.animate({ rateFunc: m.linear }).moveTo([-1.4, y]), { runTime: 1.8 });
          s.play(
            line.animate({ rateFunc: m.linear }).moveTo([1.8, y]),
            goAround(picture, start, withWords, { rateFunc: m.linear }),
            { runTime: 1.6 },
          );
        },
      ),

      paragraph`a picture that needs more time makes the voice wait.`({ sources: [CHAPTERS] }),
      say`The voice waits for a picture that needs more time.`,
      show`a third group of bars comes in at the right, after a gap; the white line stands still in the gap while the Moon completes its way``100%`(
        (s) => {
          s.play(m.FadeIn(third, { shift: [-1.5, 0] }), { runTime: 0.9 });
          s.play(goAround(picture, start + withWords, m.TAU - withWords, { rateFunc: m.linear }), { runTime: 2 });
        },
      ),
      say`The next words start when the picture is complete.`,
      show`the white line runs into the third group, and the Moon stands still``90%`((s) => {
        s.play(line.animate({ rateFunc: m.linear }).moveTo([6, y]));
      }),

      paragraph`while the agent works, aula predicts the times with no sound.`({ sources: [CLOCKS] }),
      say`While the agent works, there is no sound.`,
      show`the speaker and the white line fade out, and each group of green bars shrinks into its own flat green line``50%`(
        (s) => {
          s.play(m.FadeOut(loud), m.FadeOut(line), { runTime: 0.5 });
          s.play(
            ...[first, second, third].map((bars) => bars.animate.stretch(0.08, 1)),
            ...flats.map((flat) => m.FadeIn(flat)),
            { runTime: 1 },
          );
          s.remove(first, second, third);
        },
      ),
      say`aula predicts how long each sentence takes, because that is fast.`,
      show`each flat line gets its two ends, one line after the other from left to right, and nothing plays``50%`(
        (s) => {
          s.play(
            m.LaggedStart(
              ...ends.map((pair) => m.LaggedStart(...pair.map((end) => m.GrowFromCenter(end)), { lagRatio: 0.6 })),
              { lagRatio: 0.9 },
            ),
            { runTime: 2 },
          );
        },
      ),

      paragraph`for the finished video, aula makes the real voice and takes the times from it.`({ sources: [CLOCKS] }),
      say`For the finished video, aula makes the real voice, and takes the times from it.`,
      show`the speaker comes back, and each group of green bars grows out of its own flat line, and is a little longer than the line``60%`(
        (s) => {
          s.play(m.FadeIn(loud), { runTime: 0.6 });
          const target = heard.copy();
          heard.stretch(0.08, 1);
          s.play(m.Transform(heard, target), m.FadeOut(...flats, ...ends.flat()), { runTime: 1.3 });
        },
      ),
      say`The pictures follow the voice that the viewer hears.`,
      show`the white line comes back and runs over the bars from left to right, and the Moon goes around the Earth with it``100%`(
        (s) => {
          line.moveTo([-5, y]);
          s.play(m.FadeIn(line), { runTime: 0.5 });
          s.play(
            line.animate({ rateFunc: m.linear }).moveTo([6.4, y]),
            goAround(picture, start, m.TAU, { rateFunc: m.linear }),
            { runTime: 3.4 },
          );
        },
      ),
    ];
  },
});
