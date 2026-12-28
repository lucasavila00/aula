import { m, say } from "@beff/aula";
import { kit } from "example-kit";

import { box, label, path, storyVideo } from "../shared/story-video.ts";

/** A seesaw: the rate is high, and the price is low. */
const seesaw = () =>
  m.VGroup(
    m
      .Polygon([-1, -2.6], [1, -2.6], [0, -0.4], { color: kit.DIM })
      .setStroke({ width: 6 })
      .setFill(kit.DIM, { opacity: 0.4 }),
    path(
      [
        [-5, -1.6],
        [5, 0.9],
      ],
      kit.INK,
      14,
    ),
    box(2.6, 1.5, [-4, -0.15], kit.LIAB, 0.6),
    label("price", [-4, -0.15], kit.INK, 48),
    box(2.6, 1.5, [4, 1.8], kit.LOSS, 0.6),
    label("rates", [4, 1.8], kit.INK, 48),
  );

export default storyVideo({ title: say`Why Bond Prices Fall When Rates Rise`, chapters: 2, picture: seesaw });
