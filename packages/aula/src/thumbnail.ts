// The thumbnail of a video (#1642): the picture of the video in the lists of the site. The
// `thumbnail` function of `AulaVideo` gives one mobject from the theme of the video; aula puts it
// on the background of the theme in the 16:9 frame of a chapter and draws one frame. The function
// gets no scene: a thumbnail has no move, no narration and no heading. The browser paints the
// frame on demand (the stills of the article, aula-player), and `aula preview` writes it.
import { AulaError } from "aula-engine";

import { type ChapterSlot, drawScene, FRAME_HEIGHT, FRAME_WIDTH, Mobject, type SceneRun } from "./engine.ts";
import { Rectangle } from "./geometry.ts";
import type { Theme } from "./theme.ts";

/** The seconds of the one frame of a thumbnail. */
const ONE_FRAME = 1 / 60;

/** Draws `thumbnail` for `theme`: the scene of one frame, its mobject on the background of the
 * theme. A value that is not a mobject is `thumbnail-invalid`, at the `AulaVideo` call `call`. */
export function drawThumbnail(
  thumbnail: (theme: Theme) => Mobject,
  theme: Theme,
  slot: ChapterSlot,
  call: Error,
): SceneRun {
  return drawScene((s) => {
    const picture: unknown = thumbnail(theme);
    if (!(picture instanceof Mobject)) {
      throw new AulaError(
        {
          severity: "error",
          code: "thumbnail-invalid",
          message: "the thumbnail function does not give a mobject",
          hint: "give one mobject: m.VGroup(a, b) for more",
          stack: [],
          related: [],
        },
        call,
      );
    }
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
