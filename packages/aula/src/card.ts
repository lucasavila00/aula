// The chapter card: the default `card` of a project (`card`). The heading is big in the middle, with "Chapter 2" above it, and
// nobody speaks it. Then the card fades out. The title card (chapter 0) has only the title, and shows it while it is spoken.
//
// The engine gives the times of the card (`Heading`); all the layout and the motion are
// here, with the same API as a chapter (`m`).
import type { NarrationLanguage, Point } from "aula-engine";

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

/** The default card: at `start` the kicker fades in, then the heading
 * (0.8 seconds in all). Then the card fades out (0.7 seconds), and nothing stays. The card of a chapter is gone 0.1 seconds
 * before the first word, so the first move can start before its word. The title card is gone 1 second after the last sound of the
 * title: its speech has 0.2 seconds of silence before `end`. A function declaration: `m.theme` holds it, and `theme.ts` loads in a cycle with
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
  s.wait(Math.max(0, heading.end + (heading.chapter > 0 ? 0.2 : 0.1) - s.time));
  s.play(FadeOut(picture, { shift: RISE }), { runTime: 0.7 });
}
