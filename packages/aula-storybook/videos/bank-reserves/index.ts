import { m, say } from "@beff/aula";
import { kit } from "example-kit";

import { box, label, path, person, storyVideo } from "../shared/story-video.ts";

/** A jar that holds a small part of what people paid in. */
const reserve = () =>
  m.VGroup(
    box(3.8, 1.3, [0, -2.05], kit.CASH, 0.8),
    label("10%", [0, -2.05], kit.BG, 60),
    path(
      [
        [-2, 2.8],
        [-2, -2.8],
        [2, -2.8],
        [2, 2.8],
      ],
      kit.INK,
      10,
    ),
    m.DashedLine([-2, 1.9], [2, 1.9]).setStroke(kit.DIM, { width: 5 }),
    ...[-5, 5].map((x) => person([x, -1.2], kit.LIAB, 5)),
  );

export default storyVideo({ title: say`Why Banks Keep a Reserve`, chapters: 3, picture: reserve });
