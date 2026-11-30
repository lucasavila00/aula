/** Figures and props: figure, actor, padlock, ruler, document. */
import {
  type Color,
  type Mobject,
  type Plain,
  AnnularSector,
  Arc,
  BOLD,
  Circle,
  DOWN,
  LEFT,
  Line,
  RIGHT,
  Rectangle,
  RoundedRectangle,
  Text,
  UP,
  VGroup,
  mul,
  options,
} from "@beff/lonim";

import { type FiniteNumber, Parsers } from "./parsers.ts";
import { INK, VIOLET } from "./palette.ts";

export interface FigureOptions {
  color: Color;
  scale: FiniteNumber;
  /** The name underneath. `null`: no name. */
  label: string | null;
  /** The font size of the label. */
  size: FiniteNumber;
  /** The fill opacity. */
  fill: FiniteNumber;
}

const FIGURE: Plain<FigureOptions> = {
  color: VIOLET,
  scale: 1.0,
  label: null,
  size: 17.0,
  fill: 0.85,
};

/** A person: head and shoulders, with an optional label underneath. Child 0 is the glyph. */
export function figure(given: Partial<Plain<FigureOptions>> = {}): Mobject {
  const o = options("Figure", given, FIGURE, Parsers.FigureOptions);
  const head = Circle({ radius: 0.13 })
    .setFill(o.color, { opacity: o.fill })
    .setStroke(o.color, { width: 0.0, opacity: 1.0 });
  const shoulders = AnnularSector({ innerRadius: 0.0, outerRadius: 0.24, angle: Math.PI, startAngle: 0.0 })
    .setFill(o.color, { opacity: o.fill })
    .setStroke(o.color, { width: 0.0, opacity: 1.0 })
    .nextTo(head, DOWN, { buff: 0.04 });
  const body = VGroup(head, shoulders).scale(o.scale);
  const group = VGroup(body);
  if (o.label !== null) {
    group.add(Text(o.label, { fontSize: o.size, color: o.color }).nextTo(body, DOWN, { buff: 0.08 }));
  }
  return group;
}

/** An institution that acts on the picture (regulator, central bank, court): a solid box
 * with its name, marked as a node. `width` fixes the box width (null: fit the name). */
export function actor(name: string, color: Color, width: number | null, size: number): Mobject {
  const label = Text(name, { fontSize: size, color: INK, weight: BOLD });
  const frame = RoundedRectangle({
    width: width === null ? label.width + 0.4 : width,
    height: label.height + 0.32,
    cornerRadius: 0.1,
  })
    .setStroke(color, { width: 2.5, opacity: 1.0 })
    .setFill(color, { opacity: 0.35 });
  label.moveTo(frame);
  return VGroup(frame, label).markNode(true);
}

/** A small padlock: the asset cannot be turned into cash now (usual: DIM, scale 1). */
export function padlock(color: Color, scale: number): Mobject {
  const body = RoundedRectangle({ width: 0.26, height: 0.2, cornerRadius: 0.04 })
    .setStroke(color, { width: 2.0, opacity: 1.0 })
    .setFill(color, { opacity: 0.9 });
  const shackle = Arc({ radius: 0.09, startAngle: 0.0, angle: Math.PI })
    .setStroke(color, { width: 3.0, opacity: 1.0 })
    .nextTo(body, UP, { buff: 0.0 });
  return VGroup(body, shackle).scale(scale);
}

/** A vertical measuring bracket from `bottom` to `top` at `x` (usual: INK, tick 0.14). */
export function ruler(bottom: number, top: number, x: number, color: Color, tick: number): Mobject {
  return VGroup(
    Line([x, bottom], [x, top]).setStroke(color, { width: 2.0, opacity: 1.0 }),
    Line([x - tick, bottom], [x + tick, bottom]).setStroke(color, { width: 2.0, opacity: 1.0 }),
    Line([x - tick, top], [x + tick, top]).setStroke(color, { width: 2.0, opacity: 1.0 }),
  );
}

/** A sheet of paper with four text lines: a contract or terms (usual: VIOLET, 0.5 x 0.62).
 * Children: page, lines (a group of 4). */
export function document(color: Color, width: number, height: number): Mobject {
  const page = Rectangle({ width, height })
    .setStroke(color, { width: 2.0, opacity: 1.0 })
    .setFill(color, { opacity: 0.2 });
  const items = Array.from({ length: 4 }, () =>
    Line(mul(LEFT, width * 0.32), mul(RIGHT, width * 0.32)).setStroke(color, { width: 1.5, opacity: 1.0 }),
  );
  const lines = VGroup(...items)
    .arrange(DOWN, { buff: height * 0.13 })
    .moveTo(page);
  return VGroup(page, lines);
}
