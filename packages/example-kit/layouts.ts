/** Layouts and small pieces: note, dateTag, houseArrow, pill, card, box, chip, erased, Ladder. */
import {
  type Animation,
  type Color,
  type Mobject,
  type Plain,
  type Point,
  Arrow,
  BOLD,
  DOWN,
  DR,
  FadeTransform,
  Rectangle,
  RoundedRectangle,
  Text,
  UP,
  UR,
  VGroup,
  component,
  options,
} from "@beff/lonim";

import { type FiniteNumber, Parsers } from "./parsers.ts";
import { DIM, EQUITY, INK, LOSS, LOSS_FILL, exempt } from "./palette.ts";

/** Small corner tag (bottom right, size 15, DIM) marking schematic quantities.
 * Required on illustrative numbers. */
export function note(text: string): Mobject {
  return exempt(Text(text, { fontSize: 15.0, color: DIM }).toCorner(DR, { buff: 0.3 }));
}

/** A date pinned to the top-right corner (size 19, EQUITY). */
export function dateTag(text: string): Mobject {
  return Text(text, { fontSize: 19.0, color: EQUITY }).toCorner(UR, { buff: 0.35 });
}

/** An arrow with the kit's proportions: gap 0.1, tip 0.2, tip at most 0.25 of the length.
 * `width` is the stroke width. */
export function houseArrow(start: Point, end: Point, color: Color, width: number): Mobject {
  return Arrow(start, end, {
    color,
    strokeWidth: width,
    buff: 0.1,
    tipLength: 0.2,
    maxTipLengthToLengthRatio: 0.25,
  });
}

/** A labelled chip: an actor, a concept, a group of people. A node (arrows avoid it).
 * Usual values: size 20, fill 0.18 (fill opacity), pad 0.22. */
export function pill(text: string, color: Color, size: number, fill: number, pad: number): Mobject {
  const label = Text(text, { fontSize: size, color });
  const frame = RoundedRectangle({
    width: label.width + 2.0 * pad,
    height: label.height + 1.4 * pad,
    cornerRadius: 0.12,
  })
    .setStroke(color, { width: 2.0, opacity: 1.0 })
    .setFill(color, { opacity: fill });
  label.moveTo(frame);
  return VGroup(frame, label).markNode(true);
}

/** A frame: a rounded rectangle node. Usual values: color FAINT, fill 0 (fill opacity), radius 0.14. */
export function card(width: number, height: number, color: Color, fill: number, radius: number): Mobject {
  return RoundedRectangle({ width, height, cornerRadius: radius })
    .setStroke(color, { width: 2.0, opacity: 1.0 })
    .setFill(color, { opacity: fill })
    .markNode(true);
}

/** A card with centred INK text: a bank, an instrument. Usual values: 5.4 x 1.3, size 20.
 * The text shrinks to fit `width - 0.4`. */
export function box(text: string, color: Color, width: number, height: number, size: number): Mobject {
  const frame = card(width, height, color, 0.08, 0.14);
  const label = Text(text, { fontSize: size, color: INK })
    .fitWidth(width - 0.4)
    .moveTo(frame);
  return VGroup(frame, label).markNode(true);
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

const CHIP: Plain<ChipOptions> = {
  width: 0.7,
  label: null,
  size: 18.0,
  opacity: 0.5,
};

/** A loose amount being carried: a filled rectangle `height` high (child 0), with an
 * optional INK label (child 1). */
export function chip(height: number, color: Color, given: Partial<Plain<ChipOptions>> = {}): Mobject {
  const o = options("Chip", given, CHIP, Parsers.ChipOptions);
  const rect = Rectangle({ width: o.width, height })
    .setStroke(color, { width: 2.0, opacity: 1.0 })
    .setFill(color, { opacity: o.opacity });
  const group = VGroup(rect);
  if (o.label !== null) {
    group.add(Text(o.label, { fontSize: o.size, color: INK }).moveTo(rect));
  }
  return group;
}

/** The solid red outline with a faint red fill that a claim becomes when it no longer
 * exists: a changed copy of `rect`. */
export function erased(rect: Mobject): Mobject {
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

const LADDER: Plain<LadderOptions> = {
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
export function Ladder(rows: readonly (readonly [string, Color])[], given: Partial<Plain<LadderOptions>> = {}) {
  const o = options("LadderOpts", given, LADDER, Parsers.LadderOptions);
  const rungs = VGroup(
    ...rows.map(([name, color]) => {
      const rect = Rectangle({ width: o.width, height: o.height })
        .setStroke(color, { width: 4.0, opacity: 1.0 })
        .setFill(color, { opacity: 0.3 });
      const label = Text(name, { fontSize: o.size, color: INK }).moveTo(rect);
      if (!o.labels) {
        label.setOpacity(0.0);
      }
      return VGroup(rect, label);
    }),
  ).arrange(DOWN, { buff: o.buff });
  const group = VGroup(rungs);
  if (o.top !== null) {
    group.add(Text(o.top, { fontSize: 16.0, color: DIM }).nextTo(rungs, UP, { buff: 0.12 }));
  }
  if (o.bottom !== null) {
    group.add(Text(o.bottom, { fontSize: 16.0, color: DIM }).nextTo(rungs, DOWN, { buff: 0.12 }));
  }
  const rung = (i: number): Mobject => group.submobjects[0]!.submobjects[i]!;
  return component("Ladder", group, {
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
    empty(index: number): Animation[] {
      const row = rung(index);
      const rect = row.submobjects[0]!;
      const name = row.submobjects[1]!;
      return [FadeTransform(rect, erased(rect)), name.animate.setColor(LOSS)];
    },
    /** The rung becomes a solid red outline with a faint red fill and its name a bold
     * red `label` of `size`: the claim no longer exists. Returns an array of Anims. */
    erase(index: number, label: string, size: number): Animation[] {
      const row = rung(index);
      const rect = row.submobjects[0]!;
      const name = row.submobjects[1]!;
      return [
        FadeTransform(rect, erased(rect)),
        FadeTransform(name, Text(label, { fontSize: size, color: LOSS, weight: BOLD }).moveTo(name)),
      ];
    },
  });
}
