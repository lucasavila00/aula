import { m, say } from "@beff/aula";

import { BLUE, GREEN, GREY, INK, RED } from "../shared/first-week-colors.ts";
import { box, path, storyVideo } from "../shared/story-video.ts";

/** A board: the cards move from the left column to the right one. */
const board = () =>
  m.VGroup(
    ...[
      { color: RED, cards: 3 },
      { color: BLUE, cards: 2 },
      { color: GREEN, cards: 1 },
    ].flatMap(({ color, cards }, at) => {
      const x = (at - 1) * 4.1;
      return [
        box(3.6, 6, [x, 0], GREY, 0.2),
        path(
          [
            [x - 1.3, 2.5],
            [x + 0.3, 2.5],
          ],
          INK,
          12,
        ),
        ...Array.from({ length: cards }, (_, card) => box(2.9, 1.2, [x, 1.4 - card * 1.5], color, 0.6)),
      ];
    }),
  );

export default storyVideo({ title: say`How We Plan the Week`, chapters: 2, picture: board });
