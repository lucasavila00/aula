// The chapter card: the default `card` of a project (`card`). While the heading is spoken, or for the time to read it when nobody speaks it, the
// heading is big in the middle, with "Chapter 2" above it. Then the card fades out. The card of the intro
// (chapter 0) has only the title.
//
// The engine gives the times of the heading cue (`Heading`); all the layout and the motion are
// here, with the same API as a chapter (`m`).
import type { Point } from "aula-engine";
import type { NarrationLanguage } from "aula-contract";

import { FadeIn, FadeOut, Succession, Wait } from "./animations.ts";
import { Text, VGroup, type Heading, type Mobject, type Scene, type TextOptions } from "./engine.ts";

import type { Theme } from "./theme.ts";

/** The widest heading of a card: a longer one shrinks to this width. */
const CARD_WIDTH = 12.5;

/** From the baseline of the kicker to the top of the capitals of the heading. */
const KICKER_GAP = 0.5;

/** How far a card moves up while it fades in, and while it fades out. */
const RISE: Point = [0, 0.15];

/** The word before the number of a chapter, in each language of the narration. */
const CHAPTER: Readonly<Record<NarrationLanguage, string>> = { en: "Chapter", "pt-BR": "Capítulo", es: "Capítulo" };

/** A line of text that is placed by its capitals and its baseline, so a letter that goes below the
 * baseline ("p", "q") does not move it. */
interface Line {
  text: Mobject;
  /** The height of its capitals. */
  capital: number;
  /** Puts it in the middle of the frame, with its baseline at `y`. */
  baselineAt: (y: number) => void;
}

/** The line `content`, not wider than `CARD_WIDTH`. The letter H stands on the baseline and has the
 * height of the capitals: a copy of the line with an H before it gives the two measures. */
function lineOf(content: string, style: TextOptions): Line {
  const text = Text(content, style);
  const [h, ...letters] = Text(`H${content}`, style).submobjects;
  const scale = Math.min(1, CARD_WIDTH / text.width);
  text.scale(scale);
  const capital = (h?.height ?? 0) * scale;
  const below = ((h?.getBottom()[1] ?? 0) - VGroup(...letters).getBottom()[1]) * scale;
  return { text, capital, baselineAt: (y) => void text.moveTo([0, y - below + text.height / 2]) };
}

/** The picture of a card: a group of the heading and the kicker, a small text above it (an empty
 * group when `kicker` is ""). */
export function chapterCard(title: string, kicker: string, { picture: theme }: Theme): Mobject {
  const big = lineOf(title, { role: "heading", fontSize: theme.headingSize, color: theme.heading });
  if (kicker === "") {
    big.baselineAt(0.2 - big.capital / 2);
    return VGroup(big.text, VGroup());
  }
  const small = lineOf(kicker, { fontSize: theme.kickerSize, color: theme.accent });
  const baseline = 0.3 - (big.capital + KICKER_GAP + small.capital) / 2;
  big.baselineAt(baseline);
  small.baselineAt(baseline + big.capital + KICKER_GAP);
  return VGroup(big.text, small.text);
}

/** The default card: on the first word of the heading cue the kicker fades in, then the heading
 * (0.8 seconds in all). 0.3 seconds after the cue ends, the card fades out (0.7 seconds), and
 * nothing stays. The card of the intro starts to go after 0.1 seconds: its speech has 0.2 seconds of silence at its end, so the card is
 * gone 1 second after the last sound, at the end of the intro or when its first paragraph starts. A function declaration: `m.theme` holds it, and `theme.ts` loads in a cycle with
 * `engine.ts`, before this module runs. */
export function card(s: Scene, heading: Heading): void {
  const kicker = heading.chapter > 0 ? `${CHAPTER[heading.language]} ${String(heading.chapter)}` : "";
  const picture = chapterCard(heading.title, kicker, heading.theme);
  const [title = VGroup(), small = VGroup()] = picture.submobjects;
  s.wait(Math.max(0, heading.start - s.time));
  s.play(
    ...(kicker === "" ? [] : [FadeIn(small, { runTime: 0.4 })]),
    Succession(Wait(0.2), FadeIn(title, { shift: RISE, runTime: 0.6 })),
  );
  s.wait(Math.max(0, heading.end + (heading.chapter > 0 ? 0.3 : 0.1) - s.time));
  s.play(FadeOut(picture, { shift: RISE }), { runTime: 0.7 });
}
