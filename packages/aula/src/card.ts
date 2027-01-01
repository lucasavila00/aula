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
import { engine } from "./run-engine.ts";

import type { Theme } from "./theme.ts";

/** The widest line of a card, two thirds of the frame. A wider title breaks into two lines. A title that is too long for two
 * lines shrinks to this width. */
const CARD_WIDTH = 9.5;

/** From the baseline of a line of the title to the baseline of the next one, in heights of its capitals. */
const LINE_STEP = 1.75;

/** From the baseline of the kicker to the top of the capitals of the heading. */
const KICKER_GAP = 0.5;

/** How far a card moves up while it fades in, and while it fades out. */
const RISE: Point = [0, 0.15];

/** The word before the number of a chapter, in each language of the narration. */
const CHAPTER: Readonly<Record<NarrationLanguage, string>> = { en: "Chapter", "pt-BR": "Capítulo", es: "Capítulo" };

/** Lines of text that are placed by their capitals and their baselines, so a letter that goes below the
 * baseline ("p", "q") does not move them. */
interface Lines {
  text: Mobject;
  /** From the top of the capitals of the first line to the baseline of the last one. */
  height: number;
  /** Puts the lines in the middle of the frame, with the baseline of the last one at `y`. */
  baselineAt: (y: number) => void;
}

/** The lines `contents`, all at one size, and not wider than `CARD_WIDTH`. The letter H stands on the baseline and has the
 * height of the capitals: a copy of a line with an H before it gives the two measures. */
function linesOf(contents: readonly string[], style: TextOptions): Lines {
  const lines = contents.map((content) => {
    const text = Text(content, style);
    const [h, ...letters] = Text(`H${content}`, style).submobjects;
    return { text, capital: h?.height ?? 0, below: (h?.getBottom()[1] ?? 0) - VGroup(...letters).getBottom()[1] };
  });
  const scale = Math.min(1, CARD_WIDTH / Math.max(...lines.map(({ text }) => text.width)));
  for (const { text } of lines) text.scale(scale);
  const capital = (lines[0]?.capital ?? 0) * scale;
  const step = capital * LINE_STEP;
  return {
    text: VGroup(...lines.map(({ text }) => text)),
    height: capital + step * (lines.length - 1),
    baselineAt: (y) => {
      for (const [i, { text, below }] of lines.entries()) {
        text.moveTo([0, y + step * (lines.length - 1 - i) - below * scale + text.height / 2]);
      }
    },
  };
}

/** The picture of a card: a group of the heading and the kicker, a small text above it (an empty
 * group when `kicker` is ""). A title that is wider than two thirds of the frame is in two lines, with the line break of
 * the captions in `language`. */
export function chapterCard(
  title: string,
  kicker: string,
  { picture: theme }: Theme,
  language: NarrationLanguage,
): Mobject {
  const size = theme.headingSize;
  const lines = engine().titleLines(title, language, { role: "heading", slant: "upright" }, size, CARD_WIDTH);
  const big = linesOf(lines, { role: "heading", fontSize: size, color: theme.heading });
  if (kicker === "") {
    big.baselineAt(0.2 - big.height / 2);
    return VGroup(big.text, VGroup());
  }
  const small = linesOf([kicker], { fontSize: theme.kickerSize, color: theme.accent });
  const baseline = 0.3 - (big.height + KICKER_GAP + small.height) / 2;
  big.baselineAt(baseline);
  small.baselineAt(baseline + big.height + KICKER_GAP);
  return VGroup(big.text, small.text);
}

/** The default card: on the first word of the heading cue the kicker fades in, then the heading
 * (0.8 seconds in all). 0.3 seconds after the cue ends, the card fades out (0.7 seconds), and
 * nothing stays. The card of the intro starts to go after 0.1 seconds: its speech has 0.2 seconds of silence at its end, so the card is
 * gone 1 second after the last sound, at the end of the intro or when its first paragraph starts. A function declaration: `m.theme` holds it, and `theme.ts` loads in a cycle with
 * `engine.ts`, before this module runs. */
export function card(s: Scene, heading: Heading): void {
  const kicker = heading.chapter > 0 ? `${CHAPTER[heading.language]} ${String(heading.chapter)}` : "";
  const picture = chapterCard(heading.title, kicker, heading.theme, heading.language);
  const [title = VGroup(), small = VGroup()] = picture.submobjects;
  s.wait(Math.max(0, heading.start - s.time));
  s.play(
    ...(kicker === "" ? [] : [FadeIn(small, { runTime: 0.4 })]),
    Succession(Wait(0.2), FadeIn(title, { shift: RISE, runTime: 0.6 })),
  );
  s.wait(Math.max(0, heading.end + (heading.chapter > 0 ? 0.3 : 0.1) - s.time));
  s.play(FadeOut(picture, { shift: RISE }), { runTime: 0.7 });
}
