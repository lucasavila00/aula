import { expect, test } from "vitest";

import { captionStyle, captionsList } from "../src/captions.ts";
import { VIDEO, videoFormat } from "../src/media.ts";

test("the caption line of the player, in pixels of the frame, scaled from its 480-pixel picture", () => {
  expect(captionStyle({ on: true, size: "medium", colors: "white-on-dark" }, VIDEO)).toEqual({
    size: 27,
    lineHeight: 1.35 * 27,
    paddingX: 18,
    paddingY: 6,
    radius: 9,
    // 8 % of the height.
    bottom: 0.08 * 720,
    color: 0xffffffff,
    // --aula-caption-bg: #000000c7.
    background: 0x000000c7,
  });
  expect(captionStyle({ on: true, size: "large", colors: "yellow-on-dark" }, videoFormat(1080, 60))).toMatchObject({
    size: 54,
    color: 0xffe14dff,
  });
  expect(captionStyle({ on: true, size: "small", colors: "white-on-dark" }, VIDEO)).toMatchObject({ size: 22.5 });
});

test("the concat list shows each caption picture from its start to its end, and the blank between and after", () => {
  const subs = [
    { start: 0, end: 1.5, text: "One.", words: [] },
    { start: 2, end: 3.25, text: "Two.", words: [] },
  ];
  expect(captionsList(subs, ["/w/0.png", "/w/1.png"], "/w/blank.png", 4).split("\n")).toEqual([
    "ffconcat version 1.0",
    "file '/w/0.png'",
    "duration 1.500000",
    "file '/w/blank.png'",
    "duration 0.500000",
    "file '/w/1.png'",
    "duration 1.250000",
    // A second past the end of the video.
    "file '/w/blank.png'",
    "duration 1.750000",
    "file '/w/blank.png'",
    "",
  ]);
});
