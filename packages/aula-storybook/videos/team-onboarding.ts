import { AulaPlaylist, m, say } from "@beff/aula";

import { box, label, path, storyVideo } from "./story-video.ts";

const PAPER = "#F6F1E7";
const INK = "#1E2630";
const GREY = "#A9AFB5";
const RED = "#B4432C";
const BLUE = "#2F6DB5";
const GREEN = "#3B8C6E";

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

/** A closed padlock over the dots of a password. */
const padlock = () =>
  m.VGroup(
    m.Arc({ radius: 1.1, startAngle: 0, angle: Math.PI, arcCenter: [0, 1.4] }).setStroke(INK, { width: 24 }),
    ...[-1.1, 1.1].map((x) =>
      path(
        [
          [x, 1.4],
          [x, 0.6],
        ],
        INK,
        24,
      ),
    ),
    box(3.8, 2.8, [0, -0.7], BLUE, 1),
    m.Dot([0, -0.45], { radius: 0.36, color: PAPER }),
    path(
      [
        [0, -0.5],
        [0, -1.35],
      ],
      PAPER,
      20,
    ),
    ...[-5.6, -4.3, -3, 3, 4.3, 5.6].map((x) => m.Dot([x, -0.7], { radius: 0.3, color: GREY })),
  );

/** The playlist of the project "Team onboarding" (data.ts). */
export const teamOnboarding = AulaPlaylist({
  id: "first-week",
  title: "Your first week",
  theme: { picture: { background: PAPER, ink: INK, heading: INK, accent: RED, noticeColor: "#616B76" } },
  videos: [
    storyVideo({
      id: "first-day",
      linkId: "01sLnx5HFZmc0aD1Bd2uMA",
      title: say`Your First Day`,
      chapters: 3,
      picture: checklist,
    }),
    storyVideo({
      id: "plan-the-week",
      linkId: "qlKeI_5aSnMYrgtSGG3x0A",
      title: say`How We Plan the Week`,
      chapters: 2,
      picture: board,
    }),
    storyVideo({
      id: "bug-report",
      linkId: "Q-_rLdSrCxI_7R1Lwc9q0A",
      title: say`Write a Bug Report That Helps`,
      chapters: 3,
      picture: bugReport,
    }),
    storyVideo({
      id: "safe-account",
      linkId: "lb5DJ1WpRM0OJaag-shhYQ",
      title: say`Keep Your Account Safe`,
      chapters: 2,
      picture: padlock,
    }),
  ],
});
