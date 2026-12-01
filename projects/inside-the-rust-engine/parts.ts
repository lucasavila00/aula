// The recurring objects of this video (the storyboard header of index.ts): the colours, the scene
// tree, the teal picture, code panels, the frame grid, the film strip and the pixel grid. Only this
// project uses them, so they stay here and not in the example kit.
import { m } from "@beff/aula";

import { kit } from "example-kit";

/** The picture that a chapter draws. */
export const PIC = kit.ASSET;
/** The engine component. */
export const ENGINE = kit.VIOLET;
/** The renderer component. */
export const RENDER = kit.LIAB;
/** Narration audio. */
export const AUDIO = kit.CASH;
/** A value that changes over time: progress, a keyframe. */
export const VALUE = kit.EQUITY;
/** A finding or an error. */
export const RED = kit.LOSS;
/** Structure. */
export const GREY = kit.DIM;
export const FAINT = kit.FAINT;
export const INK = kit.INK;

/** A label in the house font. */
export const label = (text: string, color: m.Color = INK, size = 22): m.Mobject =>
  m.Text(text, { fontSize: size, color });

/** An arrow in a colour. */
export const arrow = (from: m.Point, to: m.Point, color: m.Color = GREY): m.Mobject =>
  m.Arrow(from, to, { buff: 0.06 }).setColor(color);

/** A rounded box with a faint fill of its colour. */
export const frameBox = (width: number, height: number, color: m.Color, fill = 0.14): m.Mobject =>
  m
    .RoundedRectangle({ width, height, cornerRadius: 0.1 })
    .setStroke(color, { width: 3 })
    .setFill(color, { opacity: fill });

/** The teal picture: a box with a short white label, at `center`, at `scale`. */
export function picture(center: m.Point, scale = 1): { group: m.Mobject; box: m.Mobject; text: m.Mobject } {
  const box = m
    .RoundedRectangle({ width: 2.2 * scale, height: 1.3 * scale, cornerRadius: 0.12 * scale })
    .setStroke(PIC, { width: 4 * scale })
    .setFill(PIC, { opacity: 0.35 })
    .moveTo(center);
  const text = m.Text("aula", { fontSize: 30 * scale, color: INK }).moveTo(center);
  return { group: m.VGroup(box, text), box, text };
}

/** A node of the scene tree: a small rounded box with its kind inside. */
export function treeNode(kind: string, center: m.Point, width = 1.3): m.Mobject {
  const frame = m
    .RoundedRectangle({ width, height: 0.5, cornerRadius: 0.08 })
    .setStroke(GREY, { width: 2.5 })
    .setFill(FAINT, { opacity: 1 })
    .moveTo(center);
  return m.VGroup(frame, label(kind, INK, 18).moveTo(center));
}

/** A grey line of the tree from the bottom of `parent` to the top of `child`. */
export const edge = (parent: m.Mobject, child: m.Mobject): m.Mobject =>
  m.Line([parent.getCenter()[0], parent.bottom()], [child.getCenter()[0], child.top()]).setStroke(GREY, { width: 2 });

/** A code panel with a short excerpt of a real file. With no language, the code is plain text. */
export function code(codeString: string, opts: { language?: string; size?: number } = {}): m.CodeMobject {
  return m.Code({
    codeString,
    ...(opts.language === undefined ? {} : { language: opts.language }),
    background: "rectangle",
    addLineNumbers: false,
    paragraphConfig: { fontSize: opts.size ?? 20 },
  });
}

/** The frame grid: `count` grey ticks from `x0`, `step` apart, at height `y`, on a base line. */
export function frameGrid(
  x0: number,
  step: number,
  count: number,
  y: number,
): { group: m.Mobject; ticks: m.Mobject[]; base: m.Mobject; x: (i: number) => number } {
  const x = (i: number): number => x0 + i * step;
  const ticks = Array.from({ length: count }, (_, i) =>
    m.Line([x(i), y], [x(i), y + 0.3]).setStroke(GREY, { width: 2.5 }),
  );
  const base = m.Line([x0, y], [x(count - 1), y]).setStroke(GREY, { width: 2 });
  return { group: m.VGroup(base, ...ticks), ticks, base, x };
}

/** A white word tick at `x`, from height `y`. */
export const wordTick = (x: number, y: number, height = 0.3): m.Mobject =>
  m.Line([x, y], [x, y + height]).setStroke(INK, { width: 3.5 });

/** One small frame of a film strip: an outline with a small teal box inside, `shift` right of
 * its center. */
export function stripFrame(center: m.Point, shift = 0): m.Mobject {
  const outline = m.Rectangle({ width: 1.2, height: 0.72 }).setStroke(GREY, { width: 2 }).moveTo(center);
  const box = picture([center[0] + shift, center[1]], 0.26).box;
  return m.VGroup(outline, box);
}

/** A grid of square pixels, `cols` by `rows`, `cell` wide, centred on `center`. `paint(c, r)`
 * gives the colour of the pixel in column `c` and row `r` (row 0 at the top). */
export function pixelGrid(
  center: m.Point,
  cols: number,
  rows: number,
  cell: number,
  paint: (c: number, r: number) => m.Color,
): { group: m.Mobject; rows: m.Mobject[] } {
  const [cx, cy] = center;
  const lines: m.Mobject[] = [];
  for (let r = 0; r < rows; r += 1) {
    const squares: m.Mobject[] = [];
    for (let c = 0; c < cols; c += 1) {
      squares.push(
        m
          .Square({ sideLength: cell * 0.9 })
          .setStroke(GREY, { width: 0 })
          .setFill(paint(c, r), { opacity: 1 })
          .moveTo([cx + (c - (cols - 1) / 2) * cell, cy - (r - (rows - 1) / 2) * cell]),
      );
    }
    lines.push(m.VGroup(...squares));
  }
  return { group: m.VGroup(...lines), rows: lines };
}

/** A word drawn as its letter shapes only, not as a text: the engine's text checks do not apply
 * to it. A chapter that shows a text breaking those rules draws the text this way. */
export function glyphWord(text: string, size: number, color: m.Color = INK): m.Mobject {
  const t = m.Text(text, { fontSize: size, color });
  return m.VGroup(...t.submobjects.map((g) => g.copy()));
}

/** A dashed rectangle outline made of short lines, `width` by `height`, at `center`. */
export function dashedOutline(width: number, height: number, center: m.Point, color: m.Color = INK): m.Mobject {
  const [cx, cy] = center;
  const [x0, x1, y0, y1] = [cx - width / 2, cx + width / 2, cy - height / 2, cy + height / 2];
  const dashes: m.Mobject[] = [];
  const side = (a: m.Point, b: m.Point, n: number): void => {
    for (let i = 0; i < n; i += 1) {
      const t0 = i / n;
      const t1 = (i + 0.55) / n;
      dashes.push(
        m
          .Line(
            [a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0],
            [a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1],
          )
          .setStroke(color, { width: 2.5 }),
      );
    }
  };
  side([x0, y1], [x1, y1], 5);
  side([x1, y1], [x1, y0], 3);
  side([x1, y0], [x0, y0], 5);
  side([x0, y0], [x0, y1], 3);
  return m.VGroup(...dashes);
}
