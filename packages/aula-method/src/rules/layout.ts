// The layout rules of the method (RULES.md, Pictures): each reads the stage after each
// animation of `aula check` (the `play` hook) and reports a text or a shape that the viewer
// cannot read. Each finding is reported one time for each chapter: at the first play that
// shows it.

import type { NoOptions, RegionFact, Report, Rule, Stage, TextFact } from "@beff/aula";

import { bottom, bx, type Bx, covers, grown, inside, overlap, quote, within } from "./box.ts";

/** The texts that the viewer sees: drawn above `seenOpacity`. */
const shownTexts = (stage: Stage, seenOpacity: number): TextFact[] =>
  stage.texts.filter((t) => t.opacity > seenOpacity);

/** The painted regions that the viewer sees: drawn above `seenOpacity`. */
const shownRegions = (stage: Stage, seenOpacity: number): RegionFact[] =>
  stage.regions.filter((r) => r.opacity > seenOpacity);

/** A report that keeps only the first finding of each key of a chapter. */
function once(): (key: string, report: Report, message: string) => void {
  const seen = new Set<string>();
  return (key, report, message) => {
    if (seen.has(key)) return;
    seen.add(key);
    report({ message, hint: HINTS[key.split("|")[0] ?? ""] });
  };
}

const HINTS: Readonly<Record<string, string>> = {
  brief: "keep the text on screen until a later move, or do not show it",
  tiny: "make the font size larger",
  glyph: "use characters that the font has, or draw the symbol as a shape",
  frame:
    "move it into the safe area: the frame less the margin of the camera modes on each side, and clear of the docked heading by the same margin (see Safe area in the Chapters page)",
  notice:
    "move it up: the notice band takes the bottom of the frame, and the content stays above it by the margin of the camera modes (toEdge and toCorner take the top of the band as the bottom edge)",
  caption:
    "move it up: captions and the controls of a player cover the bottom quarter of the frame (y below −2), so a text stays above it",
  arrow: "move the arrow or the text",
  overlap: "move one of the texts",
  shape: "move the text clear of the box, or fade the box before the caption",
  contrast:
    "use a colour with a contrast of 4.5:1 or more on its background; to dim a text, change its colour to a grey, not its opacity",
  heavy: "make the file smaller: fewer pixels, or a format that compresses more, as WebP or JPEG",
  picture: "show the picture smaller: aula draws it at the limit, so it is less sharp than the frame",
};

/** `layout-brief`: a text that leaves in the move that shows it is never on screen at the end
 * of a move, so the viewer cannot read it. */
export const layoutBrief: Rule<{ seenOpacity: number }> = {
  summary: "A text leaves in the move that shows it.",
  options: { seenOpacity: 0.2 },
  create({ seenOpacity }) {
    const report = once();
    /** Each text on screen (not the chrome): the move that showed it, and its last text (a
     * number that counts is one text). */
    const since = new Map<number, { move: number; text: string }>();
    return {
      play(stage, out) {
        const visible = shownTexts(stage, seenOpacity).filter((t) => !t.chrome);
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

/** `layout-tiny`: a text smaller than `minFontSize` is not readable in the export. */
export const layoutTiny: Rule<{ minFontSize: number; seenOpacity: number }> = {
  summary: "A text is smaller than the minimum font size.",
  options: { minFontSize: 28, seenOpacity: 0.2 },
  create({ minFontSize, seenOpacity }) {
    const report = once();
    return {
      play(stage, out) {
        for (const t of shownTexts(stage, seenOpacity)) {
          // The size comes back from the height, so a text made at the limit can be a hair below it.
          if (t.fontSize < minFontSize - 1e-6)
            report(`tiny|${t.content}`, out, `tiny text (${t.fontSize.toFixed(0)}): ${quote(t.content)}`);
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
 * or chrome out of the frame), `"notice"` (content in the notice band) or `"caption"` (a text in
 * the caption band). The key is its content, or the id of a shape. */
interface Placement {
  where: "frame" | "notice" | "caption";
  key: string;
  message: string;
}

const isText = (o: TextFact | RegionFact): o is TextFact => "text" in o;

/** The placements of the texts and the regions of the stage, in the order of the stage: the
 * chrome texts out of the frame, then the content (the texts, then the regions). */
function placements(stage: Stage, seenOpacity: number): Placement[] {
  const objects: (TextFact | RegionFact)[] = [...shownTexts(stage, seenOpacity), ...shownRegions(stage, seenOpacity)];
  const frameBox = bx(stage.frame);
  const frame: [number, number] = [stage.frame.high[0], stage.frame.high[1]];
  const half: [number, number] = [stage.safeArea.high[0], stage.safeArea.high[1]];
  const chrome = objects.filter((o) => o.chrome);
  const keepOff = chrome.map((o) => grown(bx(o.box), stage.margin));
  const out: Placement[] = [];
  for (const o of chrome) {
    if (isText(o) && !within(bx(o.box), frame))
      out.push({ where: "frame", key: o.content, message: `off-frame: ${quote(o.content)}` });
  }
  for (const o of objects.filter((each) => !each.chrome)) {
    const b = bx(o.box);
    if (!isText(o) && !overlap(b, frameBox)) continue;
    const [key, what] = isText(o) ? [o.content, quote(o.content)] : [String(o.id), `a ${o.kind}`];
    if (bottom(b) < stage.noticeBand.high[1] + stage.margin[1]) {
      out.push({ where: "notice", key, message: `in the notice band: ${what}` });
      continue;
    }
    if (within(b, half) && !keepOff.some((c) => overlap(b, c))) {
      if (isText(o) && bottom(b) < stage.captionBand.high[1])
        out.push({ where: "caption", key, message: `in the caption band: ${what}` });
      continue;
    }
    out.push({ where: "frame", key, message: `out of the safe area: ${what}` });
  }
  return out;
}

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
            if (p.where === where) report(`${where}|${p.key}`, out, p.message);
        },
      };
    },
  };
}

/** `layout-frame`: content out of the safe area (the frame less the margin of the camera modes,
 * and clear of the docked heading by the margin), or chrome out of the frame. */
export const layoutFrame: Rule<{ seenOpacity: number }> = placementRule(
  "frame",
  "Content is outside the safe area, or chrome is outside the frame.",
);

/** `notice-overlap`: content in the reserved notice band of the video, or nearer to it than the margin of
 * the camera modes. */
export const noticeOverlap: Rule<{ seenOpacity: number }> = placementRule(
  "notice",
  "Content is in the reserved notice band or nearer to it than the camera margin.",
);

/** `caption-overlap`: a text in the bottom quarter of the frame, under the captions and the
 * controls of a player. */
export const captionOverlap: Rule<{ seenOpacity: number }> = placementRule(
  "caption",
  "A text is in the bottom quarter of the frame, under the captions and the controls of a player.",
);

/** `picture-too-large`: a picture that shows more than `maxSide` pixels for a side in the 720p
 * export (with the most zoom of the camera mode): aula draws it at the limit. */
export const pictureTooLarge: Rule<{ maxSide: number }> = {
  summary: "A picture shows more pixels for a side in the 720p export than the limit.",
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
              `picture too large: ${quote(p.file)} shows ${w.toFixed(0)}×${h.toFixed(0)} pixels in the 720p export, more than ${String(maxSide)} pixels for a side`,
            );
        }
      },
    };
  },
};

/** `picture-heavy`: a picture file of `m.Image` larger than `maxBytes` bytes. */
export const pictureHeavy: Rule<{ maxBytes: number }> = {
  summary: "A picture file is larger than the maximum. The viewer downloads it before the chapter starts.",
  options: { maxBytes: 1_000_000 },
  create({ maxBytes }) {
    const report = once();
    return {
      play(stage, out) {
        for (const p of stage.pictures) {
          if (p.bytes > maxBytes)
            report(
              `heavy|${p.file}`,
              (finding) => {
                out({ ...finding, at: p.place });
              },
              `heavy picture: ${quote(p.file)} has ${(p.bytes / 1e6).toFixed(1)} MB, and the viewer downloads it before the chapter starts`,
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
