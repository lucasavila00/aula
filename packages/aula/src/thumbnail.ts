// The thumbnail of a video: the picture of the video in the lists of the site. A video gives it
// as a lazy part (ADR 16): `AulaVideo({ thumbnail: () => import("./thumbnail.ts") })`, a module
// whose default export is `AulaThumbnail((theme) => m.Mobject)`. aula puts the one mobject on the
// background of the theme in the 16:9 frame of a chapter and draws one frame. The function gets
// no scene: a thumbnail has no move, no narration and no heading. The page imports the entry of
// the bundle, calls the thunk, draws it with the theme of the video, and the browser paints the frame on
// demand (the stills of the article, aula-player); `aula preview` writes it.
import { AulaError, ownModule } from "aula-engine";

import { type ChapterSlot, drawScene, FRAME_HEIGHT, FRAME_WIDTH, hasTag, Mobject, type SceneRun } from "./engine.ts";
import { Rectangle } from "./geometry.ts";
import { currentEngine } from "./run-engine.ts";
import type { Theme } from "./theme.ts";

// A frame of this module is never the line of a use: an error is at the `AulaThumbnail` call.
ownModule(new Error("thumbnail.ts"));

/** A lazy part: write `() => import("./file.ts")`. The bundler splits the code there (ADR 16). */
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
 * the title below. Import only what it draws, never a chapter. Makes no engine call. */
export function AulaThumbnail(draw: (theme: Theme) => Mobject): AulaThumbnail {
  return { _tag: "AulaThumbnail", draw, call: new Error("AulaThumbnail") };
}

/** True for an `AulaThumbnail`: an object with the tag `"AulaThumbnail"`. */
export function isAulaThumbnail(v: unknown): v is AulaThumbnail {
  return hasTag(v, "AulaThumbnail");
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
    s.wait(currentEngine().site.catalog().frameSeconds);
  }, slot);
}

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
