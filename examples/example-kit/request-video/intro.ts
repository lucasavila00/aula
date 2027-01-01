import { m } from "@beff/aula";

import { bubble, comeOut, goAround, GREY, laptop, moon, person } from "./assets.ts";

/** The moves of the intro, in order. The note of each `show` says what its move shows. */
export function intro() {
  const computer = laptop(6).moveTo([0, 0.6]);
  const asker = person(2.6).moveTo([-5.4, 0.3]);
  const request = bubble(moon(1.1)).moveTo([-3, 1.4]);
  const way = m.Arrow([-4, 0.6], [1.95, 0.6], { buff: 0, tipLength: 0.3, strokeWidth: 6 }).setColor(GREY);

  return {
    theMoonGoesAround: (s: m.Scene) => {
      s.play(m.FadeIn(computer), { runTime: 0.7 });
      s.play(goAround(computer.screen, 0.9, 1.2 * m.PI), { runTime: 3.4 });
    },
    aPersonAsked: (s: m.Scene) => {
      s.play(computer.animate.scale(0.75).moveTo([2.9, 0.6]), m.FadeIn(asker), { runTime: 0.9 });
      s.play(comeOut(request, asker), { runTime: 0.8 });
    },
    fromTheWordsToTheScreen: (s: m.Scene) => {
      s.play(m.FadeOut(asker), request.animate.moveTo([-5.3, 0.6]), computer.animate.scale(0.7).moveTo([4.3, 0.6]), {
        runTime: 1,
      });
      s.play(m.GrowArrow(way), { runTime: 1.2 });
    },
  };
}
