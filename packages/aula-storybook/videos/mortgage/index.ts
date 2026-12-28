import { m, say } from "@beff/aula";
import { kit } from "example-kit";

import { box, path, storyVideo } from "../shared/story-video.ts";

/** Equal payments: the interest gets smaller and the loan part larger. */
const mortgage = () =>
  m.VGroup(
    ...Array.from({ length: 10 }, (_, year) => {
      const interest = 3.6 - year * 0.36;
      const x = year * 1.15 - 5.2;
      return m.VGroup(
        box(0.85, 4.8 - interest, [x, -2.6 + (4.8 - interest) / 2], kit.LIAB, 0.7),
        box(0.85, interest, [x, 2.2 - interest / 2], kit.LOSS, 0.7),
      );
    }),
    path(
      [
        [-6, -2.8],
        [6, -2.8],
      ],
      kit.DIM,
      6,
    ),
  );

export default storyVideo({ title: say`How a Mortgage Is Paid Off`, chapters: 3, picture: mortgage });
