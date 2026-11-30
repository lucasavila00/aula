/** Layouts and small pieces: note, dateTag, houseArrow, pill, card, box, chip, erased, Ladder. */
import { m } from "@beff/lonim";

import { type FiniteNumber, Parsers } from "./parsers.ts";
import { DIM, EQUITY, INK, LOSS, LOSS_FILL, exempt } from "./palette.ts";

/** Small corner tag (bottom right, size 15, DIM) marking schematic quantities.
 * Required on illustrative numbers. */
export function note(text: string): m.Mobject {
  return exempt(m.Text(text, { fontSize: 15.0, color: DIM }).toCorner(m.DR, { buff: 0.3 }));
}

/** A date pinned to the top-right corner (size 19, EQUITY). */
export function dateTag(text: string): m.Mobject {
  return m.Text(text, { fontSize: 19.0, color: EQUITY }).toCorner(m.UR, { buff: 0.35 });
}

/** An arrow with the kit's proportions: gap 0.1, tip 0.2, tip at most 0.25 of the length.
 * `width` is the stroke width. */
export function houseArrow(start: m.Point, end: m.Point, color: m.Color, width: number): m.Mobject {
  return m.Arrow(start, end, {
    color,
    strokeWidth: width,
    buff: 0.1,
    tipLength: 0.2,
    maxTipLengthToLengthRatio: 0.25,
  });
}

/** A labelled chip: an actor, a concept, a group of people. A node (arrows avoid it).
 * Usual values: size 20, fill 0.18 (fill opacity), pad 0.22. */
export function pill(text: string, color: m.Color, size: number, fill: number, pad: number): m.Mobject {
  const label = m.Text(text, { fontSize: size, color });
  const frame = m
    .RoundedRectangle({
      width: label.width + 2.0 * pad,
      height: label.height + 1.4 * pad,
      cornerRadius: 0.12,
    })
    .setStroke(color, { width: 2.0, opacity: 1.0 })
    .setFill(color, { opacity: fill });
  label.moveTo(frame);
  return m.VGroup(frame, label).markNode(true);
}

/** A frame: a rounded rectangle node. Usual values: color FAINT, fill 0 (fill opacity), radius 0.14. */
export function card(width: number, height: number, color: m.Color, fill: number, radius: number): m.Mobject {
  return m
    .RoundedRectangle({ width, height, cornerRadius: radius })
    .setStroke(color, { width: 2.0, opacity: 1.0 })
    .setFill(color, { opacity: fill })
    .markNode(true);
}

/** A card with centred INK text: a bank, an instrument. Usual values: 5.4 x 1.3, size 20.
 * The text shrinks to fit `width - 0.4`. */
export function box(text: string, color: m.Color, width: number, height: number, size: number): m.Mobject {
  const frame = card(width, height, color, 0.08, 0.14);
  const label = m
    .Text(text, { fontSize: size, color: INK })
    .fitWidth(width - 0.4)
    .moveTo(frame);
  return m.VGroup(frame, label).markNode(true);
}

export interface ChipOptions {
  width: FiniteNumber;
  /** The label. `null`: none. */
  label: string | null;
  /** The font size of the label. */
  size: FiniteNumber;
  /** The fill opacity. */
  opacity: FiniteNumber;
}

const CHIP: m.Plain<ChipOptions> = {
  width: 0.7,
  label: null,
  size: 18.0,
  opacity: 0.5,
};

/** A loose amount being carried: a filled rectangle `height` high (child 0), with an
 * optional INK label (child 1). */
export function chip(height: number, color: m.Color, given: Partial<m.Plain<ChipOptions>> = {}): m.Mobject {
  const o = m.options("Chip", given, CHIP, Parsers.ChipOptions);
  const rect = m
    .Rectangle({ width: o.width, height })
    .setStroke(color, { width: 2.0, opacity: 1.0 })
    .setFill(color, { opacity: o.opacity });
  const group = m.VGroup(rect);
  if (o.label !== null) {
    group.add(m.Text(o.label, { fontSize: o.size, color: INK }).moveTo(rect));
  }
  return group;
}

/** The solid red outline with a faint red fill that a claim becomes when it no longer
 * exists: a changed copy of `rect`. */
export function erased(rect: m.Mobject): m.Mobject {
  return rect.copy().setFill(LOSS, { opacity: LOSS_FILL }).setStroke(LOSS, { width: 2.5, opacity: 1.0 });
}

export interface LadderOptions {
  /** The width of a rung. */
  width: FiniteNumber;
  /** The height of a rung. */
  height: FiniteNumber;
  /** The gap between rungs. */
  buff: FiniteNumber;
  /** The font size of the labels. */
  size: FiniteNumber;
  /** The caption above. `null`: none. */
  top: string | null;
  /** The caption below. `null`: none. */
  bottom: string | null;
  /** Show the names. */
  labels: boolean;
}

const LADDER: m.Plain<LadderOptions> = {
  width: 4.0,
  height: 0.75,
  buff: 0.08,
  size: 21.0,
  top: null,
  bottom: null,
  labels: true,
};

/** Stacked, labelled blocks, top rung first: a capital structure or a priority order.
 * `rows` are `[name, color]` rungs, top first. Child 0 is the group of rungs, each a group
 * (rect, label); optional captions follow.
 * Methods: mob(), rung(i), rects(), empty(i), erase(i, label, size). */
export function Ladder(rows: readonly (readonly [string, m.Color])[], given: Partial<m.Plain<LadderOptions>> = {}) {
  const o = m.options("LadderOpts", given, LADDER, Parsers.LadderOptions);
  const rungs = m
    .VGroup(
      ...rows.map(([name, color]) => {
        const rect = m
          .Rectangle({ width: o.width, height: o.height })
          .setStroke(color, { width: 4.0, opacity: 1.0 })
          .setFill(color, { opacity: 0.3 });
        const label = m.Text(name, { fontSize: o.size, color: INK }).moveTo(rect);
        if (!o.labels) {
          label.setOpacity(0.0);
        }
        return m.VGroup(rect, label);
      }),
    )
    .arrange(m.DOWN, { buff: o.buff });
  const group = m.VGroup(rungs);
  if (o.top !== null) {
    group.add(m.Text(o.top, { fontSize: 16.0, color: DIM }).nextTo(rungs, m.UP, { buff: 0.12 }));
  }
  if (o.bottom !== null) {
    group.add(m.Text(o.bottom, { fontSize: 16.0, color: DIM }).nextTo(rungs, m.DOWN, { buff: 0.12 }));
  }
  const rung = (i: number): m.Mobject => group.submobjects[0]!.submobjects[i]!;
  return m.component("Ladder", group, {
    /** The group. */
    mob() {
      return group;
    },
    /** Rung `i` (top is 0): a group (rect, label). */
    rung,
    /** The rectangles of the rungs, top first: targets for blocks to morph into. */
    rects() {
      return group.submobjects[0]!.submobjects.map((r) => r.submobjects[0]!);
    },
    /** The rung's fill drains to a solid red outline with a faint red fill; its name
     * stays and turns red. Returns an array of Anims. */
    empty(index: number): m.Animation[] {
      const row = rung(index);
      const rect = row.submobjects[0]!;
      const name = row.submobjects[1]!;
      return [m.FadeTransform(rect, erased(rect)), name.animate.setColor(LOSS)];
    },
    /** The rung becomes a solid red outline with a faint red fill and its name a bold
     * red `label` of `size`: the claim no longer exists. Returns an array of Anims. */
    erase(index: number, label: string, size: number): m.Animation[] {
      const row = rung(index);
      const rect = row.submobjects[0]!;
      const name = row.submobjects[1]!;
      return [
        m.FadeTransform(rect, erased(rect)),
        m.FadeTransform(name, m.Text(label, { fontSize: size, color: LOSS, weight: m.BOLD }).moveTo(name)),
      ];
    },
  });
}
