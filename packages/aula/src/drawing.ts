// A drawing: one still picture that code gives, `AulaDrawing((theme) => m.Mobject)`, the default export of its module.
// `aula.json` names the module of the thumbnail of a video, the picture of the video in the lists of the site, and
// `aula draw` gets a module on stdin. aula puts the one mobject on the background of the theme in the 16:9 frame of a
// chapter and draws one frame. The function gets no scene: a drawing has no move, no narration and no heading.
import { AulaError, error, FPS, ownModule, type FilePlace } from "aula-engine";

import { type ChapterSlot, drawScene, hasTag, Mobject, placeIn, type Scene } from "./engine.ts";
import type { Theme } from "./theme.ts";

// A frame of this module is never the line of a use: an error is at the `AulaDrawing` call.
ownModule(new Error("drawing.ts"));

/** One still picture: the default export of the module that `thumbnail` of `aula.json` names, and of the code on stdin of
 * `aula draw`. */
export interface AulaDrawing {
  readonly _tag: "AulaDrawing";
  /** The picture: one mobject (`m.VGroup` for more), made from the theme. */
  readonly draw: (theme: Theme) => Mobject;
  /** The AulaDrawing call: the place of its diagnostics. */
  readonly call: Error;
}

/** `export default AulaDrawing((theme) => m.Circle({ radius: 2, color: theme.picture.accent }))`: one still picture. It is
 * the thumbnail of a video, or the code of `aula draw`. The theme is that of the video, or that of the project in
 * `aula draw`. Do not write the title in a thumbnail: the card shows the title below. Import only what it draws, never a
 * chapter. Makes no engine call. */
export function AulaDrawing(draw: (theme: Theme) => Mobject): AulaDrawing {
  return { _tag: "AulaDrawing", draw, call: new Error("AulaDrawing") };
}

/** True for an `AulaDrawing`: an object with the tag `"AulaDrawing"`. */
export function isAulaDrawing(v: unknown): v is AulaDrawing {
  return hasTag(v, "AulaDrawing");
}

/** The error `drawing-invalid`: `message` says what is wrong in a drawing. It is at `call`, or at `place`. */
export const invalidDrawing = (
  message: string,
  call: Error | null | undefined,
  place?: FilePlace | null | undefined,
): AulaError =>
  new AulaError(
    error(message, {
      code: "drawing-invalid",
      hint: "write `export default AulaDrawing((theme) => m.Circle())`: its function gives one object of m, and m.VGroup(a, b) for more",
    }),
    call,
    place,
  );

/** Draws `drawing` for `theme`: the scene of one frame, its mobject on the background of the
 * theme. A value that is not a mobject is `drawing-invalid`, and a scene over the limit `limit-scene`: each is at the
 * `AulaDrawing` call. */
export function drawDrawing(drawing: AulaDrawing, theme: Theme, slot: ChapterSlot): ReturnType<typeof drawScene> {
  const draw = (s: Scene): void => {
    const picture: unknown = drawing.draw(theme);
    if (!(picture instanceof Mobject)) {
      throw invalidDrawing("the function of the drawing does not give an object of m", drawing.call);
    }
    s.add(picture);
    s.wait(1 / FPS);
  };
  return drawScene(draw, theme.picture.background, slot, placeIn(drawing.call, slot));
}
