import { m, say } from "@beff/aula";

import { BLUE, GREY, INK, PAPER } from "../shared/first-week-colors.ts";
import { box, path, storyVideo } from "../shared/story-video.ts";

/** A closed padlock over the dots of a password. */
const padlock = () =>
  m.VGroup(
    m.Arc({ radius: 1.1, startAngle: 0, angle: Math.PI, arcCenter: [0, 1.4] }).setStroke(INK, { width: 24 }),
    ...[-1.1, 1.1].map((x) =>
      path(
        [
          [x, 1.4],
          [x, 0.6],
        ],
        INK,
        24,
      ),
    ),
    box(3.8, 2.8, [0, -0.7], BLUE, 1),
    m.Dot([0, -0.45], { radius: 0.36, color: PAPER }),
    path(
      [
        [0, -0.5],
        [0, -1.35],
      ],
      PAPER,
      20,
    ),
    ...[-5.6, -4.3, -3, 3, 4.3, 5.6].map((x) => m.Dot([x, -0.7], { radius: 0.3, color: GREY })),
  );

export default storyVideo({ title: say`Keep Your Account Safe`, chapters: 2, picture: padlock });
