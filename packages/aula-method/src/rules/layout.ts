// The layout rules of the method (RULES.md, Pictures): each reads the stage after each
// animation of `aula check` (the `play` hook) and reports a text or a shape that the viewer
// cannot read. Each finding is reported one time for each chapter: at the first play that
// shows it.

import {
  count,
  type NoOptions,
  type Rect,
  type RegionFact,
  type Report,
  type Rule,
  type Stage,
  type TextFact,
} from "@beff/aula";

import { bottom, bx, type Bx, covers, inside, moved, overlap, quote, top, within } from "./box.ts";

/** The texts that the viewer sees: drawn above `seenOpacity`. */
const shownTexts = (stage: Stage, seenOpacity: number): TextFact[] =>
  stage.texts.filter((t) => t.opacity > seenOpacity);

/** The painted regions that the viewer sees: drawn above `seenOpacity`. */
const shownRegions = (stage: Stage, seenOpacity: number): RegionFact[] =>
  stage.regions.filter((r) => r.opacity > seenOpacity);

/** A report that keeps only the first finding of each key of a chapter. The hint is that of the first
 * word of the key, or `hint`. */
function once(): (key: string, report: Report, message: string, hint?: string | null | undefined) => void {
  const seen = new Set<string>();
  return (key, report, message, hint) => {
    if (seen.has(key)) return;
    seen.add(key);
    report({ message, hint: hint ?? HINTS[key.split("|")[0] ?? ""] });
  };
}

/** The place of the camera in a key, so that a text has one finding for each view of it: it can be
 * good in the full picture and cut in a close one. It is empty in the full picture and for a thing in
 * screen space, which the camera does not change. */
function viewOf(stage: Stage, o: TextFact | RegionFact): string {
  if (o.fixedInFrame || !cameraMoved(stage)) return "";
  const { low, high } = stage.camera.frame;
  return [...low, ...high].map(units).join(" ");
}

const samePoint = (p: readonly number[], q: readonly number[]): boolean =>
  p.every((x, i) => Math.abs(x - (q[i] ?? x)) < 1e-6);

/** Whether the camera shows another part of the scene than the full picture. */
function cameraMoved(stage: Stage): boolean {
  const [a, b] = [stage.camera.frame, stage.frame];
  return !samePoint(a.low, b.low) || !samePoint(a.high, b.high);
}

/** The hint of a text that is at a bad place only for the camera. */
const CAMERA_HINT = "move the camera frame, or make it wider";

const HINTS: Readonly<Record<string, string>> = {
  brief: "keep the text on screen until a later move, or do not show it",
  tiny: "make the font size larger",
  glyph: "use characters that the font has, or draw the symbol as a shape",
  frame:
    "move it into the safe area: the frame less the margin of the ambient motion on each side (see Safe area in the Chapters page)",
  notice:
    "move it up: the notice band takes the bottom of the frame, and the content stays above it by the margin of the ambient motion (toEdge and toCorner take the top of the band as the bottom edge)",
  caption:
    "move it up: captions and the controls of a player cover the bottom quarter of the frame (y below −2), so a text stays above it",
  arrow: "move the arrow or the text",
  overlap: "move one of the texts",
  shape: "move the text clear of the box, or fade the box before the caption",
  picture: "show the picture smaller: aula draws it at the limit, so it is less sharp than the frame",
};

/** `layout-brief`: a text that leaves in the move that shows it is never on screen at the end
 * of a move, so the viewer cannot read it. */
export const layoutBrief: Rule<{ seenOpacity: number }> = {
  summary: "A text leaves in the move that shows it.",
  options: { seenOpacity: 0.2 },
  create({ seenOpacity }) {
    const report = once();
    /** Each text that a move shows (not a text in screen space): the move that showed it, and its last text (a
     * number that counts is one text). */
    const since = new Map<number, { move: number; text: string }>();
    return {
      play(stage, out) {
        // The card comes and goes before the first move.
        if (stage.move === 0) return;
        const visible = shownTexts(stage, seenOpacity).filter((t) => !t.fixedInFrame);
        const ids = new Set(visible.map((t) => t.id));
        for (const [id, { move, text }] of since) {
          if (ids.has(id)) continue;
          since.delete(id);
          if (move === stage.move)
            report(`brief|${String(id)}`, out, `brief: ${quote(text)} leaves in the move that shows it`);
        }
        for (const t of visible) since.set(t.id, { move: since.get(t.id)?.move ?? stage.move, text: t.content });
      },
    };
  },
};

/** `layout-tiny`: a text smaller than `minFontSize` on the screen is not readable in the export. */
export const layoutTiny: Rule<{ minFontSize: number; seenOpacity: number }> = {
  summary: "A text is smaller on the screen than the minimum font size.",
  options: { minFontSize: 28, seenOpacity: 0.2 },
  create({ minFontSize, seenOpacity }) {
    const report = once();
    return {
      play(stage, out) {
        for (const t of shownTexts(stage, seenOpacity)) {
          // The size comes back from the height, so a text made at the limit can be a hair below it.
          const size = t.screenFontSize;
          if (size < minFontSize - 1e-6)
            report(`tiny|${t.content}|${viewOf(stage, t)}`, out, `tiny text (${size.toFixed(0)}): ${quote(t.content)}`);
        }
      },
    };
  },
};

/** `layout-glyph` (an error): a character that no font of the video has is drawn as a box. */
export const layoutGlyph: Rule<{ seenOpacity: number }> = {
  summary: "A character that no font of the video has.",
  severity: "error",
  options: { seenOpacity: 0.2 },
  create({ seenOpacity }) {
    const report = once();
    return {
      play(stage, out) {
        for (const t of shownTexts(stage, seenOpacity)) {
          const missing = t.missingGlyphs.join("");
          if (missing !== "")
            report(`glyph|${t.content}`, out, `no glyph for ${quote(missing)} (a box is drawn): ${quote(t.content)}`);
        }
      },
    };
  },
};

/** Where an object of the stage breaks the safe area: `"frame"` (content out of the safe area,
 * or a text in screen space that is out of the frame), `"notice"` (content in the notice band) or `"caption"` (a text in
 * the caption band). The key is its content, or the id of a shape, and the view of the camera. */
interface Placement {
  where: "frame" | "notice" | "caption";
  key: string;
  message: string;
  hint?: string | null | undefined;
}

const isText = (o: TextFact | RegionFact): o is TextFact => "text" in o;

/** The name of an object in a finding: a text in quotes, or `a Dot`. */
const named = (o: TextFact | RegionFact): string => (isText(o) ? quote(o.content) : `a ${o.kind}`);

/** The key of an object in a finding: the content of a text, or the id of a shape. */
const keyOf = (o: TextFact | RegionFact): string => (isText(o) ? o.content : String(o.id));

/** The placements of the texts and the regions of the stage, in the order of the stage: the
 * texts in screen space that are out of the frame, then the content (the texts, then the regions).
 *
 * When the camera shows a part of the scene, only the texts count, at their place on the screen: a
 * shape can go past the edge, and a text that is fully outside is not seen. */
function placements(stage: Stage, seenOpacity: number): Placement[] {
  const objects: (TextFact | RegionFact)[] = [...shownTexts(stage, seenOpacity), ...shownRegions(stage, seenOpacity)];
  const frameBox = bx(stage.frame);
  const frame: [number, number] = [stage.frame.high[0], stage.frame.high[1]];
  const half: [number, number] = [stage.safeArea.high[0], stage.safeArea.high[1]];
  const noticeEdge = stage.noticeBand.high[1] + stage.margin[1];
  const captionEdge = stage.captionBand.high[1];
  /** What is wrong with content that has the box `b`: the kind of the finding and its first words. */
  const problem = (b: Bx, text: boolean): { where: Placement["where"]; what: string } | null | undefined => {
    if (bottom(b) < noticeEdge) return { where: "notice", what: "in the notice band" };
    if (!within(b, half)) return { where: "frame", what: "out of the safe area" };
    if (text && bottom(b) < captionEdge) return { where: "caption", what: "in the caption band" };
    return null;
  };
  /** The move that leaves content with the box `b` with no problem. An object that no such move
   * corrects is too large for its place. */
  const correction = (b: Bx, text: boolean): string => {
    const dx = into(b.x - b.width / 2, b.x + b.width / 2, -half[0], half[0]);
    const lowest = text ? Math.max(noticeEdge, captionEdge) : noticeEdge;
    const dy = into(bottom(b), top(b), lowest, half[1]);
    if (problem(moved(b, dx, dy), text) != null) return "make it smaller";
    const parts = [
      ...(dx === 0 ? [] : [`${Math.abs(dx).toFixed(2)} ${dx > 0 ? "right" : "left"}`]),
      ...(dy === 0 ? [] : [`${Math.abs(dy).toFixed(2)} ${dy > 0 ? "up" : "down"}`]),
    ];
    return `move it ${parts.join(" and ")}`;
  };
  const out: Placement[] = [];
  for (const o of objects.filter((each) => each.fixedInFrame)) {
    if (isText(o) && !within(bx(o.box), frame))
      out.push({ where: "frame", key: o.content, message: `off-frame: ${quote(o.content)}` });
  }
  for (const o of objects.filter((each) => !each.fixedInFrame)) {
    const b = bx(o.screenBox);
    const close = cameraMoved(stage);
    if (close && !isText(o)) continue;
    if ((close || !isText(o)) && !overlap(b, frameBox)) continue;
    const found = problem(b, isText(o));
    if (found == null) continue;
    if (close) {
      const what = found.where === "frame" ? "cut by the edge of what the camera shows" : found.what;
      const key = `${keyOf(o)}|${viewOf(stage, o)}`;
      out.push({ where: found.where, key, message: `${what}: ${named(o)}`, hint: CAMERA_HINT });
      continue;
    }
    out.push({
      where: found.where,
      key: keyOf(o),
      message: `${found.what}: ${named(o)} (${place(o.box)}); ${correction(b, isText(o))}`,
    });
  }
  return out;
}

/** The distance `d` rounded up to 0.01. A distance that is a whole 0.01 gets 0.01 more: the
 * object must not stop on the edge, where the rounding of a sum can put it on the wrong side. */
const enough = (d: number): number => Math.ceil(d * 100 + 1e-6) / 100;

/** The shift that puts the side from `low` to `high` between `from` and `to`; 0 when it is there. */
function into(low: number, high: number, from: number, to: number): number {
  if (low < from) return enough(from - low);
  return high > to ? -enough(high - to) : 0;
}

/** The box of an object in a finding, in scene units: `x -1.59 to -1.37, y 3.07 to 3.29`. */
function place({ low, high }: Rect): string {
  const side = (axis: 0 | 1) => `${units(low[axis])} to ${units(high[axis])}`;
  return `x ${side(0)}, y ${side(1)}`;
}

/** `n` to 0.01, with no minus sign on a zero. */
const units = (n: number): string => n.toFixed(2).replace(/^-(?=0\.00$)/, "");

/** A rule that reports the placements of `where`. */
function placementRule(where: Placement["where"], summary: string): Rule<{ seenOpacity: number }> {
  return {
    summary,
    options: { seenOpacity: 0.2 },
    create({ seenOpacity }) {
      const report = once();
      return {
        play(stage, out) {
          for (const p of placements(stage, seenOpacity))
            if (p.where === where) report(`${where}|${p.key}`, out, p.message, p.hint);
        },
      };
    },
  };
}

/** `layout-frame`: content out of the safe area (the frame less the margin of the ambient motion),
 * or a text in screen space that is out of the frame. */
export const layoutFrame: Rule<{ seenOpacity: number }> = placementRule(
  "frame",
  "Content is outside the safe area, or a text in screen space is outside the frame.",
);

/** `notice-overlap`: content in the reserved notice band of the video, or nearer to it than the margin of
 * the ambient motion. */
export const noticeOverlap: Rule<{ seenOpacity: number }> = placementRule(
  "notice",
  "Content is in the reserved notice band or nearer to it than the margin of the ambient motion.",
);

/** `caption-overlap`: a text in the bottom quarter of the frame, under the captions and the
 * controls of a player. */
export const captionOverlap: Rule<{ seenOpacity: number }> = placementRule(
  "caption",
  "A text is in the bottom quarter of the frame, under the captions and the controls of a player.",
);

/** `picture-too-large`: a picture that shows more than `maxSide` pixels for a side in the 1080p
 * export (with the most zoom of the ambient motion): aula draws it at the limit. */
export const pictureTooLarge: Rule<{ maxSide: number }> = {
  summary: "A picture shows more pixels for a side in the 1080p export than the limit.",
  options: { maxSide: 8192 },
  create({ maxSide }) {
    const report = once();
    return {
      play(stage, out) {
        for (const p of stage.pictures) {
          const [w, h] = p.exportPixels;
          if (Math.max(w, h) > maxSide)
            report(
              `picture|${p.file}`,
              out,
              `picture too large: ${quote(p.file)} shows ${count(Math.round(w))}×${count(Math.round(h))} pixels in the 1080p export, more than ${count(maxSide)} pixels for a side`,
            );
        }
      },
    };
  },
};

/** `layout-arrow`: an arrow whose shaft crosses a text. */
export const layoutArrow: Rule<{ margin: number; seenOpacity: number }> = {
  summary: "An arrow shaft crosses a text.",
  options: { margin: 0.02, seenOpacity: 0.2 },
  create({ margin, seenOpacity }) {
    const report = once();
    return {
      play(stage, out) {
        for (const arrow of stage.arrows.filter((a) => a.opacity > seenOpacity)) {
          const [start, end] = [arrow.start, arrow.end];
          const near = stage.near(arrow.box, margin);
          for (const t of near) {
            if (!("text" in t) || t.opacity <= seenOpacity) continue;
            const b = bx(t.box);
            const crosses = Array.from({ length: 21 }, (_, i) => (i + 2) / 24).some((k) =>
              inside([start[0] + (end[0] - start[0]) * k, start[1] + (end[1] - start[1]) * k], b, margin),
            );
            if (crosses)
              report(
                `arrow|${t.content}|${start[0].toFixed(2)}|${start[1].toFixed(2)}`,
                out,
                `arrow crosses text: ${quote(t.content)}`,
              );
          }
        }
      },
    };
  },
};

/** `layout-overlap`: two texts nearer than `gap` (a line of a paragraph at a time). */
export const layoutOverlap: Rule<{ gap: number; seenOpacity: number }> = {
  summary: "Two texts are nearer than the gap.",
  options: { gap: 0.06, seenOpacity: 0.2 },
  create({ gap, seenOpacity }) {
    const report = once();
    return {
      play(stage, out) {
        for (const [a, b] of stage.textPairs(gap)) {
          if (a.opacity <= seenOpacity || b.opacity <= seenOpacity) continue;
          const [lo, hi] = a.content <= b.content ? [a.content, b.content] : [b.content, a.content];
          report(`overlap|${lo}|${hi}`, out, `text overlap: ${quote(a.content)} / ${quote(b.content)}`);
        }
      },
    };
  },
};

/** `layout-shape`: a text that crosses the edge of a shape (a text inside a box is fine). */
export const layoutShape: Rule<{ seenOpacity: number }> = {
  summary: "A text crosses the edge of a shape.",
  options: { seenOpacity: 0.2 },
  create({ seenOpacity }) {
    const report = once();
    return {
      play(stage, out) {
        for (const t of shownTexts(stage, seenOpacity)) {
          const lines: Bx[] = t.lines.map(bx);
          for (const r of stage.near(t.box, 0)) {
            if ("text" in r || r.inArrow || r.opacity <= seenOpacity) continue;
            const shape = bx(r.box);
            if (shape.width <= 0 || shape.height <= 0) continue;
            if (lines.some((line) => overlap(line, shape) && !covers(shape, line)))
              report(`shape|${t.content}|${String(r.id)}`, out, `text overlaps shape: ${quote(t.content)}`);
          }
        }
      },
    };
  },
};

/** `layout-contrast`: a line of a text with a contrast below `minContrast` on its backdrop. */
export const layoutContrast: Rule<{ minContrast: number; seenOpacity: number }> = {
  summary: "A text has a contrast below the minimum on its backdrop.",
  options: { minContrast: 4.5, seenOpacity: 0.2 },
  create({ minContrast, seenOpacity }) {
    const report = once();
    return {
      play(stage, out) {
        for (const t of shownTexts(stage, seenOpacity)) {
          const low = t.contrast.find((ratio) => ratio != null && ratio < minContrast);
          if (low != null)
            report(
              `contrast|${t.content}`,
              out,
              `low contrast: ${quote(t.content)} has ${low.toFixed(1)}:1 on its background`,
              `use a colour with a contrast of ${String(minContrast)}:1 or more on its background; to dim a text, change its colour to a grey, not its opacity`,
            );
        }
      },
    };
  },
};

/** `shared-object-play`: two animations of one play that change the same object: the later one
 * wins for it. */
export const sharedObjectPlay: Rule<NoOptions> = {
  summary: "Two animations of one play change the same object.",
  options: {},
  create: () => ({
    play(stage, report) {
      const shared = stage.shared;
      if (shared == null) return;
      const [first, second] = shared;
      report({
        message: `animations ${String(first)} and ${String(second)} of this play change the same object: animation ${String(second)} wins for it, and the change of animation ${String(first)} is lost there`,
        hint: "play them in two plays, or animate the parts separately",
      });
    },
  }),
};
