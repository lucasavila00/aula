// The picture of all objects of the video, in each state and at the smallest size of the plan:
//
//   cd projects/en
//   pnpm aula draw /tmp/objects.png < ../../examples/example-kit/request-video/asset-examples.ts
import { m } from "@beff/aula";

import {
  bubble,
  code,
  earth,
  laptop,
  magnifier,
  mark,
  moon,
  page,
  panel,
  person,
  plan,
  robot,
  sentence,
  speaker,
  steps,
  storyboard,
  sun,
  time,
  voice,
  words,
} from "example-kit/request-video";

const row = (y: number, ...items: m.Mobject[]) =>
  m
    .VGroup(...items)
    .arrange(m.RIGHT, { buff: 0.35 })
    .moveTo([0, y]);

export default () =>
  m.VGroup(
    row(3, person(1.6), bubble(moon(0.8)), robot(1.6), magnifier(1.1), page(1.6), plan(1.7), laptop(2.6)),
    row(
      1.25,
      sun(1),
      sun(1, "orange"),
      earth(1),
      moon(0.8),
      moon(0.8, "wrong"),
      sun(1, "sketch"),
      earth(1, "sketch"),
      moon(0.8, "sketch"),
      storyboard(1.8),
      panel(1.8),
    ),
    row(
      -0.25,
      code(0.8),
      speaker(0.8),
      m.VGroup(voice(2, 0.8, true), time(1.1)),
      voice(2, 0.8, false),
      sentence("The Moon goes around the Earth.", 28),
    ),
    row(
      -1.4,
      person(0.8),
      robot(0.8),
      magnifier(0.55),
      page(0.8),
      plan(0.9),
      bubble(moon(0.4), "right"),
      mark(true, 0.4),
      mark(false, 0.4),
      code(0.5),
      laptop(1.6),
      words(1.4),
    ),
    steps(["Sources", "Plan", "Objects", "Script", "Animation"]).scale(0.75).moveTo([0, -3]),
  );
