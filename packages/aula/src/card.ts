// The chapter card: the default `card` of a project (`card`). While the
// heading cue is spoken, the heading is big in the middle, with the chapter number above it
// (the kicker) and an accent rule below it. Then the heading docks in the top left, and the
// number follows it. The title card (chapter 0) has no number.
//
// The engine gives the times of the heading cue and keeps the chrome (the hooks of `Heading`);
// all the layout and the motion are here, with the same API as a chapter (`m`).
import { FadeIn, Succession, Transform, Wait } from "./animations.ts";
import {
  DOWN,
  firstHalf,
  RIGHT,
  rushFrom,
  Text,
  UL,
  UP,
  VGroup,
  type Animation,
  type Heading,
  type Mobject,
  type Scene,
} from "./engine.ts";
import { Line } from "./geometry.ts";

import type { Theme } from "./theme.ts";

/** The gap between the docked heading and its chapter number, also on each frame while the
 * heading docks. */
export const NUMBER_GAP = 0.3;

/** The widest heading of a card: a longer one shrinks to this width. */
const CARD_WIDTH = 12.5;

/** `n` with two digits: `03`. */
function twoDigits(n: number): string {
  return String(n).padStart(2, "0");
}

/** The big heading of a card: a group of the heading, the kicker above it (an empty group when
 * `kicker` is "") and an accent rule below it. */
export function chapterCard(title: string, kicker: string, { picture: theme }: Theme): Mobject {
  const big = Text(title, { role: "heading", fontSize: theme.headingSize, color: theme.heading });
  if (big.width > CARD_WIDTH) big.scaleToFitWidth(CARD_WIDTH);
  big.moveTo([0, 0.2]);
  const tag =
    kicker === ""
      ? VGroup()
      : Text(kicker, { fontSize: theme.kickerSize, color: theme.accent }).nextTo(big, UP, { buff: 0.35 });
  const rule = Line([-1.5, 0], [1.5, 0])
    .setStroke(theme.accent, { width: 3, opacity: 1 })
    .nextTo(big, DOWN, { buff: 0.4 });
  return VGroup(big, tag, rule);
}

/** The docked heading: a group of the heading in the top left and its number after it (an
 * empty group when `number` is ""). */
export function dockedHeading(title: string, number: string, { picture: theme }: Theme): Mobject {
  const small = Text(title, {
    role: "heading",
    fontSize: theme.dockedSize,
    color: theme.docked,
  }).toCorner(UL, {
    buff: 0.35,
  });
  const tag =
    number === ""
      ? VGroup()
      : Text(number, { fontSize: theme.numberSize, color: theme.accent }).nextTo(small, RIGHT, { buff: NUMBER_GAP });
  return VGroup(small, tag);
}

/** The member `i` of a group, or an empty group. */
function member(group: Mobject, i: number): Mobject {
  return group.submobjects[i] ?? VGroup();
}

/** `part` fades out in place during the first half of a play. */
function hide(part: Mobject): Animation {
  return part.animate({ rateFunc: firstHalf }).setOpacity(0);
}

/** `number` (docked, after `small`) moves from the middle of the way to its place while the heading
 * `title` docks to `small`, and fades in: it is hidden for the first half of the play. `rushFrom` is
 * the second half of `smooth`, the rate of the heading, so the number keeps its gap after the
 * heading on each frame. */
function followHeading(number: Mobject, title: Mobject, small: Mobject): Animation {
  const docked = number.copy();
  const [from, to] = [title.getRight(), small.getRight()];
  number.shift([(from[0] - to[0]) / 2, (from[1] - to[1]) / 2]).setOpacity(0);
  return Succession(Wait(), Transform(number, docked, { rateFunc: rushFrom }));
}

/** The default card: the big heading fades in on the first word of the heading cue. 0.3 seconds
 * after the cue ends, the heading docks (0.7 seconds): the kicker and the rule fade out in the
 * first half, and the number fades in during the second half. On each frame the number is
 * `NUMBER_GAP` after the moving heading, so it never touches it, whatever the length of the
 * heading. A function declaration: `m.theme` holds it, and `theme.ts` loads in a cycle with
 * `engine.ts`, before this module runs. */
export function card(s: Scene, heading: Heading): void {
  const { theme } = heading;
  const number = heading.chapter > 0 ? `${twoDigits(heading.chapter)} / ${twoDigits(heading.count)}` : "";
  const big = chapterCard(heading.title, number, theme);
  s.wait(Math.max(0, heading.start - s.time));
  // The card is chrome from its first frame: `fadeAll` keeps it.
  heading.chrome(big);
  s.play(FadeIn(big, { shift: [0, 0.15] }), { runTime: 0.8 });
  s.wait(Math.max(0, heading.end + 0.3 - s.time));
  const small = dockedHeading(heading.title, number, theme);
  const title = member(big, 0);
  const tag = member(small, 1);
  heading.chrome(big, tag);
  s.play(
    Transform(title, member(small, 0)),
    hide(member(big, 1)),
    hide(member(big, 2)),
    ...(number === "" ? [] : [followHeading(tag, title, member(small, 0))]),
    { runTime: 0.7 },
  );
}
