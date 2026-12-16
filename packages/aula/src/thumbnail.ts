// The thumbnail of a video: the picture of the video in the lists of the site. A video gives it
// as a lazy part (ADR 16): `AulaVideo({ thumbnail: () => import("./thumbnail.ts") })`, a module
// whose default export is `AulaThumbnail((theme) => m.Mobject)`. aula puts the one mobject on the
// background of the theme in the 16:9 frame of a chapter and draws one frame. The function gets
// no scene: a thumbnail has no move, no narration and no heading. The page loads the module alone,
// with the theme that Node writes in the listing (`ThumbnailTheme`), and the browser paints the
// frame on demand (the stills of the article, aula-player); `aula preview` writes it.
import { AulaError, type Color, fileAsset, type Lexicon, ownModule, type Voice } from "aula-engine";

import {
  type ChapterSlot,
  drawScene,
  FRAME_HEIGHT,
  FRAME_WIDTH,
  hasTag,
  Mobject,
  type Notice,
  type SceneRun,
  type Weight,
} from "./engine.ts";
import { Rectangle } from "./geometry.ts";
import { type Captions, type ColorPair, type Mode, type Theme, theme as defaultTheme, type Track } from "./theme.ts";
import type { FontFile } from "./video.ts";

// A frame of this module is never the line of a use: an error is at the `AulaThumbnail` call.
ownModule(new Error("thumbnail.ts"));

/** A part that the page loads alone: write `() => import("./file.ts")` (ADR 16). */
export type Lazy<T> = () => Promise<{ readonly default: T }>;

/** The thumbnail of a video: the default export of the module that `AulaVideo({ thumbnail })`
 * imports. */
export interface AulaThumbnail {
  readonly _tag: "AulaThumbnail";
  /** The picture: one mobject (`m.VGroup` for more), made from the theme of the video. */
  readonly draw: (theme: Theme) => Mobject;
  /** The AulaThumbnail call: the place of its diagnostics. */
  readonly call: Error;
}

/** `export default AulaThumbnail((theme) => m.Circle({ radius: 2, color: theme.picture.accent }))`:
 * the picture of a video in the lists of the site. Do not write the title in it: the card shows
 * the title below. Import only what it draws, never the video module or a chapter. Makes no
 * engine call. */
export function AulaThumbnail(draw: (theme: Theme) => Mobject): AulaThumbnail {
  return { _tag: "AulaThumbnail", draw, call: new Error("AulaThumbnail") };
}

/** True for an `AulaThumbnail`: an object with the tag `"AulaThumbnail"`. */
export function isAulaThumbnail(v: unknown): v is AulaThumbnail {
  return hasTag(v, "AulaThumbnail");
}

/** The theme of a thumbnail as plain data: the resolved theme of the video without its two
 * function fields, `picture.card` and `ruleSet`. Node writes it in the listing, and the page
 * gives it back to the thumbnail (`thumbnailThemeOf`). A thumbnail runs no card and no rule. */
export interface ThumbnailTheme {
  mode: "viewer" | Mode;
  picture: ThumbnailPicture;
  narration: {
    narrator: Voice;
    paragraphPauseSeconds: number;
    sentencePauseSeconds: number;
    lexicon: Lexicon;
  };
  captions: Captions;
  music: { track?: Track | null | undefined };
  page: { accent: ColorPair; article: boolean; slides: boolean };
}

/** The picture group of a `ThumbnailTheme`: the picture of `Theme` without its card. */
interface ThumbnailPicture {
  background: Color;
  ink: Color;
  heading: Color;
  accent: Color;
  docked: Color;
  headingSize: number;
  kickerSize: number;
  dockedSize: number;
  numberSize: number;
  headingFont: string;
  headingWeight: Weight;
  bodyFont: string;
  bodyWeight: Weight;
  monoFont: string;
  monoWeight: Weight;
  fonts: readonly FontFile[];
  notice: Notice;
}

/** The theme of the thumbnail of a video whose theme is `theme`. */
export function thumbnailTheme(theme: Theme): ThumbnailTheme {
  const { ruleSet: _ruleSet, picture, ...rest } = theme;
  const { card: _card, ...drawn } = picture;
  return { ...rest, picture: drawn };
}

/** `data` (a `ThumbnailTheme` that came as JSON) merged on `m.theme`: each font file is an
 * asset again. */
export function thumbnailThemeOf(data: ThumbnailTheme): Theme {
  return {
    ...defaultTheme,
    ...data,
    ruleSet: [],
    picture: {
      ...defaultTheme.picture,
      ...data.picture,
      fonts: data.picture.fonts.map((font) => ({ ...font, file: fileAsset(font.file.file) })),
    },
  };
}

/** Draws `thumbnail` for `theme`: the scene of one frame, its mobject on the background of the
 * theme. A value that is not a mobject is `thumbnail-invalid`, at the `AulaThumbnail` call. */
export function drawThumbnail(thumbnail: AulaThumbnail, theme: Theme, slot: ChapterSlot): SceneRun {
  return drawScene((s) => {
    const picture: unknown = thumbnail.draw(theme);
    if (!(picture instanceof Mobject)) throw invalidThumbnail(thumbnail.call);
    const background = theme.picture.background;
    s.add(
      Rectangle({
        width: FRAME_WIDTH,
        height: FRAME_HEIGHT,
        color: background,
        fillColor: background,
        fillOpacity: 1,
        strokeWidth: 0,
      }),
      picture,
    );
    s.wait(ONE_FRAME);
  }, slot);
}

/** The seconds of the one frame of a thumbnail. */
const ONE_FRAME = 1 / 60;

/** The error `thumbnail-invalid` at `call` (none: no place): the module does not give an
 * `AulaThumbnail`, or its function does not give a mobject. */
export function invalidThumbnail(call: Error | null | undefined): AulaError {
  return new AulaError(
    {
      severity: "error",
      code: "thumbnail-invalid",
      message: "the thumbnail does not give a mobject: its module gives no AulaThumbnail, or its function no mobject",
      hint: "write `export default AulaThumbnail((theme) => ...)` and give one mobject: m.VGroup(a, b) for more",
      stack: [],
      related: [],
    },
    call,
  );
}
