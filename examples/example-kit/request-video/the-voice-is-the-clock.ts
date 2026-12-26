import { m } from "@beff/aula";

import { SOUND, comeOut, goAround, panel, speaker, time, voice } from "./assets.ts";

/** The moves of the chapter "The voice is the clock", in order. The note of each `show` says what its move shows. */
export function theVoiceIsTheClock() {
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

  return {
    showVoice: (s: m.Scene) => {
      s.play(m.FadeIn(loud), m.FadeIn(picture), { runTime: 0.8 });
      s.play(comeOut(first, loud), comeOut(second, loud), { runTime: 1.2 });
    },
    startWithWords: (s: m.Scene) => {
      s.play(m.FadeIn(line), { runTime: 0.5 });
      s.play(line.animate({ rateFunc: m.linear }).moveTo([-1.4, y]), { runTime: 1.8 });
      s.play(
        line.animate({ rateFunc: m.linear }).moveTo([1.8, y]),
        goAround(picture, start, withWords, { rateFunc: m.linear }),
        { runTime: 1.6 },
      );
    },
    wait: (s: m.Scene) => {
      s.play(m.FadeIn(third, { shift: [-1.5, 0] }), { runTime: 0.9 });
      s.play(goAround(picture, start + withWords, m.TAU - withWords, { rateFunc: m.linear }), { runTime: 2 });
    },
    startNextWords: (s: m.Scene) => {
      s.play(line.animate({ rateFunc: m.linear }).moveTo([6, y]));
    },
    removeSound: (s: m.Scene) => {
      s.play(m.FadeOut(loud), m.FadeOut(line), { runTime: 0.5 });
      s.play(
        ...[first, second, third].map((bars) => bars.animate.stretch(0.08, 1)),
        ...flats.map((flat) => m.FadeIn(flat)),
        { runTime: 1 },
      );
      s.remove(first, second, third);
    },
    predictTimes: (s: m.Scene) => {
      s.play(
        m.LaggedStart(
          ...ends.map((pair) => m.LaggedStart(...pair.map((end) => m.GrowFromCenter(end)), { lagRatio: 0.6 })),
          { lagRatio: 0.9 },
        ),
        { runTime: 2 },
      );
    },
    makeVoice: (s: m.Scene) => {
      s.play(m.FadeIn(loud), { runTime: 0.6 });
      const target = heard.copy();
      heard.stretch(0.08, 1);
      s.play(m.Transform(heard, target), m.FadeOut(...flats, ...ends.flat()), { runTime: 1.3 });
    },
    followVoice: (s: m.Scene) => {
      line.moveTo([-5, y]);
      s.play(m.FadeIn(line), { runTime: 0.5 });
      s.play(
        line.animate({ rateFunc: m.linear }).moveTo([6.4, y]),
        goAround(picture, start, m.TAU, { rateFunc: m.linear }),
        { runTime: 3.4 },
      );
    },
  };
}
