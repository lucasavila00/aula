import { m } from "@beff/aula";

import { GREY, bubble, laptop, moon } from "./assets.ts";

/** The picture of the video in the lists of the site: a request, and the video that comes from it. */
export const thumbnail = (): m.Mobject =>
  m
    .VGroup(
      bubble(moon(2.4)),
      m.Arrow([0, 0], [1.5, 0], { buff: 0, tipLength: 0.35, strokeWidth: 9 }).setColor(GREY),
      laptop(5.8),
    )
    .arrange(m.RIGHT, { buff: 0.45 });
