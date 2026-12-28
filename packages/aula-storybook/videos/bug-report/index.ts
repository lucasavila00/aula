import { m, say } from "@beff/aula";

import { GREEN, GREY, INK, PAPER, RED } from "../shared/first-week-colors.ts";
import { box, label, path, storyVideo } from "../shared/story-video.ts";

/** A window with an error, and a magnifier on it. */
const bugReport = () =>
  m.VGroup(
    box(8, 5.4, [-0.6, 0.2], INK, 0.04),
    path(
      [
        [-4.5, 1.9],
        [3.3, 1.9],
      ],
      INK,
      5,
    ),
    ...[RED, "#D9A441", GREEN].map((color, at) => m.Dot([-4 + at * 0.55, 2.4], { radius: 0.17, color })),
    ...[1, 0.2, -0.6, -1.4].map((y, at) =>
      path(
        [
          [-3.8, y],
          [at % 2 === 0 ? 0 : -1, y],
        ],
        GREY,
        12,
      ),
    ),
    path(
      [
        [3.6, -1.5],
        [5.2, -3.1],
      ],
      INK,
      24,
    ),
    m.Circle({ radius: 1.7, color: INK }).setStroke({ width: 12 }).setFill(PAPER, { opacity: 1 }).moveTo([2.4, -0.3]),
    label("!", [2.4, -0.3], RED, 140),
  );

export default storyVideo({ title: say`Write a Bug Report That Helps`, chapters: 3, picture: bugReport });
