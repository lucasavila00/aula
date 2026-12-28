import { m, say } from "@beff/aula";
import { kit } from "example-kit";

import { label, path, storyVideo } from "../shared/story-video.ts";

/** The profit goes up while the cash goes down. */
const cashFlow = () =>
  m.VGroup(
    path(
      [
        [-5.6, 2.9],
        [-5.6, -2.8],
        [5.6, -2.8],
      ],
      kit.DIM,
      6,
    ),
    path(
      [
        [-5.2, -1.4],
        [-2.8, -0.6],
        [-0.4, 0],
        [2, 1.3],
        [4, 2.2],
      ],
      kit.EQUITY,
      12,
    ),
    label("profit", [5.4, 2.4], kit.EQUITY, 48),
    path(
      [
        [-5.2, 1.6],
        [-2.8, 1.9],
        [-0.4, 0.4],
        [2, -1],
        [4, -1.9],
      ],
      kit.CASH,
      12,
    ),
    label("cash", [5.3, -1.8], kit.CASH, 48),
  );

export default storyVideo({ title: say`Cash Is Not Profit`, chapters: 3, picture: cashFlow });
