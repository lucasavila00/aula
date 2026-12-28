import { m, say } from "@beff/aula";

import { GREEN, GREY, INK } from "../shared/first-week-colors.ts";
import { box, path, storyVideo } from "../shared/story-video.ts";

const tick = ([x, y]: readonly [number, number], color: m.Color) =>
  path(
    [
      [x - 0.3, y],
      [x - 0.08, y - 0.25],
      [x + 0.35, y + 0.3],
    ],
    color,
    12,
  );

/** A list with two of its four lines done. */
const checklist = () =>
  m.VGroup(
    box(6.4, 6, [0, 0], INK, 0.04),
    ...[1.95, 0.65, -0.65, -1.95].flatMap((y, at) => [
      box(0.85, 0.85, [-2.2, y], at < 2 ? GREEN : GREY, 0.15),
      path(
        [
          [-1.2, y],
          [at % 2 === 0 ? 2.4 : 1.4, y],
        ],
        at < 2 ? INK : GREY,
        12,
      ),
      ...(at < 2 ? [tick([-2.2, y], GREEN)] : []),
    ]),
  );

export default storyVideo({ title: say`Your First Day`, chapters: 3, picture: checklist });
