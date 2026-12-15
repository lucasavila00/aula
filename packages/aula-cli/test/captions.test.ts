import { expect, test } from "vitest";

import { captionsAss } from "../src/captions.ts";
import { VIDEO, videoFormat } from "../src/media.ts";

const subs = [
  { start: 0.004, end: 1.996, text: "A square\nwith sides of one unit.", words: [] },
  { start: 61.5, end: 3725.256, text: "a {brace} and a \\N", words: [] },
];

/** The fields of the style line of `ass`, by their names in its `Format` line. */
function style(ass: string): Record<string, string> {
  const lines = ass.split("\n");
  const names = (lines.find((l) => l.startsWith("Format: Name")) ?? "").slice(8).split(", ");
  const values = (lines.find((l) => l.startsWith("Style: ")) ?? "").slice(7).split(",");
  return Object.fromEntries(names.map((name, i) => [name, values[i] ?? ""]));
}

test("the captions in the picture: the caption line of the player, scaled from its 480-pixel picture", () => {
  const ass = captionsAss(subs, { on: true, size: "medium", colors: "white-on-dark" }, VIDEO);
  expect(ass).toContain("PlayResX: 1280\nPlayResY: 720\n");
  expect(style(ass)).toMatchObject({
    Fontsize: "27",
    PrimaryColour: "&H00FFFFFF",
    // Black at the alpha 0xc7 of --aula-caption-bg: ASS writes 255 - 0xc7.
    OutlineColour: "&H38000000",
    BorderStyle: "3",
    Alignment: "2",
    // The box at 8 % of the height above the bottom edge, and the text above its padding.
    MarginV: String(Math.round(0.08 * 720) + 6),
  });
  const events = ass.split("\n").filter((l) => l.startsWith("Dialogue: "));
  expect(events).toEqual([
    "Dialogue: 0,0:00:00.00,0:00:02.00,Caption,,0,0,0,,{\\xbord18\\ybord6}A square\\Nwith sides of one unit.",
    // A brace and a backslash stay text.
    "Dialogue: 0,0:01:01.50,1:02:05.26,Caption,,0,0,0,,{\\xbord18\\ybord6}a \\{brace\\} and a \\⁠N",
  ]);
});

test("the size and the colours of theme.captions; a taller picture scales them", () => {
  const ass = captionsAss(subs, { on: true, size: "large", colors: "yellow-on-dark" }, videoFormat(1080, 60));
  expect(style(ass)).toMatchObject({ Fontsize: "54", PrimaryColour: "&H004DE1FF" });
  expect(style(captionsAss(subs, { on: true, size: "small", colors: "white-on-dark" }, VIDEO))).toMatchObject({
    Fontsize: "23",
  });
});
