import { m } from "@beff/aula";

import { INK, GREY, bubble, comeOut, earth, page, person, robot, words } from "./assets.ts";

/** The moves of the chapter "Sources come first", in order. The note of each `show` says what its move shows. */
export function sourcesComeFirst(passageText: string) {
  const asker = person(2.4).moveTo([-5, 0.4]);
  const agent = robot(2.4).moveTo([5, 0.4]);
  const given = page(2.4).moveTo([2.2, 0.4]);
  const found = page(2.4).moveTo([8, 0.4]);
  // One line of the text of the page, when the page is large and at the left.
  const line = m
    .RoundedRectangle({ width: 2.55, height: 0.2, cornerRadius: 0.1 })
    .setStroke({ width: 0 })
    .setFill("#11151B", { opacity: 1 })
    .moveTo([-4.6, 0.36]);
  const passage = m.Text(passageText, { fontSize: 38, color: INK }).moveTo([0.7, 1.6]);
  const fact = words(3.4, 0.17).moveTo([0.7, -0.4]);
  const thread = m.Line([-3.25, 0.36], [-1.15, -0.4]).setStroke(GREY, { width: 3 });
  const noSource = words(2, 0.17).moveTo([5, -0.55]);
  const question = bubble(earth(0.8), "right").moveTo([2.7, 2]);

  return {
    givePage: (s: m.Scene) => {
      s.play(m.FadeIn(asker), m.FadeIn(agent), { runTime: 0.7 });
      s.play(comeOut(given, asker), { runTime: 1.5 });
    },
    findPage: (s: m.Scene) => {
      s.play(agent.animate.shift([3.4, 0]), { runTime: 0.9 });
      s.play(agent.animate.shift([-3.4, 0]), found.animate.moveTo([2.4, 0.4]), given.animate.moveTo([-0.4, 0.4]), {
        runTime: 1.2,
      });
    },
    copyPassage: (s: m.Scene) => {
      s.play(m.FadeOut(asker), m.FadeOut(given), { runTime: 0.5 });
      s.play(found.animate.scale(1.75).moveTo([-4.6, 0.6]), agent.animate.scale(0.6).moveTo([5.7, 1.4]), {
        runTime: 1.1,
      });
      s.play(m.GrowFromEdge(line, m.LEFT), { runTime: 0.6 });
      s.play(comeOut(passage, line), { runTime: 1 });
    },
    writeFact: (s: m.Scene) => {
      s.play(comeOut(fact, passage), { runTime: 0.9 });
      s.play(m.Create(thread), { runTime: 0.7 });
    },
    removeSentence: (s: m.Scene) => {
      s.play(comeOut(noSource, agent), { runTime: 0.8 });
      s.play(agent.animate.shift([0, -0.8]), noSource.animate.shift([0, -0.8]), { runTime: 0.7 });
      s.play(m.FadeOut(noSource, { shift: [0, -2.4] }), agent.animate.shift([0, 0.8]), { runTime: 0.8 });
    },
    askThePerson: (s: m.Scene) => {
      s.play(m.FadeOut(passage), m.FadeOut(fact), m.FadeOut(thread), m.FadeOut(line), { runTime: 0.5 });
      s.play(found.animate.scale(0.6).moveTo([0, -0.4]), agent.animate.scale(1 / 0.6).moveTo([5, 0.4]), {
        runTime: 0.8,
      });
      s.play(m.FadeIn(asker), comeOut(question, agent), { runTime: 0.7 });
      s.play(question.animate.moveTo([-2.6, 2]), { runTime: 1.8 });
    },
  };
}
