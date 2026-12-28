import { m, say } from "@beff/aula";
import { kit } from "example-kit";

import { box, label, path, storyVideo } from "../shared/story-video.ts";

/** A card, two banks and a shop, with the message between them. */
const payment = () =>
  m.VGroup(
    box(3, 1.9, [-5, 0], kit.EQUITY, 0.85),
    path(
      [
        [-6.4, 0.45],
        [-3.6, 0.45],
      ],
      kit.BG,
      22,
    ),
    ...[1.8, -1.8].flatMap((y) => [
      m.Arrow([-3.3, y / 4], [-1.3, y], { color: kit.DIM, strokeWidth: 7 }),
      box(2.4, 1.5, [0, y], kit.VIOLET, 0.35),
      label("bank", [0, y], kit.INK, 48),
      m.Arrow([1.3, y], [3.3, y / 4], { color: kit.DIM, strokeWidth: 7 }),
    ]),
    m
      .Circle({ radius: 1.4, color: kit.CASH })
      .setStroke({ width: 8 })
      .setFill(kit.CASH, { opacity: 0.2 })
      .moveTo([5, 0]),
    path(
      [
        [4.4, 0],
        [4.85, -0.5],
        [5.65, 0.55],
      ],
      kit.CASH,
      14,
    ),
  );

export default storyVideo({
  title: say`What Happens Between the Moment You Tap Your Card and the Moment the Shop Gets Its Money`,
  chapters: 4,
  picture: payment,
});
