// A test fixture: each chapter draws one area of m in one still. A test compares each still with its PNG in `stills/`, so a change to the drawing of m changes a pixel there.
import { AulaThumbnail, m } from "@beff/aula";

export default AulaThumbnail((theme) =>
  m
    .Graph(
      [1, 2, 3, 4],
      [
        [1, 2],
        [2, 3],
        [3, 4],
        [4, 1],
      ],
      { layout: "circular", layoutScale: 2.5 },
    )
    .setColor(theme.picture.accent),
);
