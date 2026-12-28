import { m, say } from "@beff/aula";
import { kit } from "example-kit";

import { box, path, storyVideo } from "../shared/story-video.ts";

/** Three pages, one for each statement. */
const statements = () =>
  m.VGroup(
    ...[kit.ASSET, kit.EQUITY, kit.CASH].map((color, at) => {
      const x = (at - 1) * 4.2;
      return m.VGroup(
        box(3.2, 4.8, [x, 0], color, 0.18),
        ...[1.6, 0.9, 0.2].map((y) =>
          path(
            [
              [x - 1.1, y],
              [x + 1.1, y],
            ],
            color,
            6,
          ),
        ),
        ...[0.7, 1.3, 1].map((height, bar) => box(0.55, height, [x - 0.8 + bar * 0.8, -1.8 + height / 2], color, 0.8)),
      );
    }),
  );

export default storyVideo({ title: say`The Three Statements`, chapters: 3, picture: statements });
