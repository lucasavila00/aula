/** Figures and props: figure, actor, padlock, ruler, document. */
import { m } from "@beff/lonim";

import { type FiniteNumber, Parsers } from "./parsers.ts";
import { INK, VIOLET } from "./palette.ts";

export interface FigureOptions {
  color: m.Color;
  scale: FiniteNumber;
  /** The name underneath. `null`: no name. */
  label: string | null;
  /** The font size of the label. */
  size: FiniteNumber;
  /** The fill opacity. */
  fill: FiniteNumber;
}

const FIGURE: m.Plain<FigureOptions> = {
  color: VIOLET,
  scale: 1.0,
  label: null,
  size: 17.0,
  fill: 0.85,
};

/** A person: head and shoulders, with an optional label underneath. Child 0 is the glyph. */
export function figure(given: Partial<m.Plain<FigureOptions>> = {}): m.Mobject {
  const o = m.options("Figure", given, FIGURE, Parsers.FigureOptions);
  const head = m
    .Circle({ radius: 0.13 })
    .setFill(o.color, { opacity: o.fill })
    .setStroke(o.color, { width: 0.0, opacity: 1.0 });
  const shoulders = m
    .AnnularSector({ innerRadius: 0.0, outerRadius: 0.24, angle: Math.PI, startAngle: 0.0 })
    .setFill(o.color, { opacity: o.fill })
    .setStroke(o.color, { width: 0.0, opacity: 1.0 })
    .nextTo(head, m.DOWN, { buff: 0.04 });
  const body = m.VGroup(head, shoulders).scale(o.scale);
  const group = m.VGroup(body);
  if (o.label !== null) {
    group.add(m.Text(o.label, { fontSize: o.size, color: o.color }).nextTo(body, m.DOWN, { buff: 0.08 }));
  }
  return group;
}

/** An institution that acts on the picture (regulator, central bank, court): a solid box
 * with its name, marked as a node. `width` fixes the box width (null: fit the name). */
export function actor(name: string, color: m.Color, width: number | null, size: number): m.Mobject {
  const label = m.Text(name, { fontSize: size, color: INK, weight: m.BOLD });
  const frame = m
    .RoundedRectangle({
      width: width === null ? label.width + 0.4 : width,
      height: label.height + 0.32,
      cornerRadius: 0.1,
    })
    .setStroke(color, { width: 2.5, opacity: 1.0 })
    .setFill(color, { opacity: 0.35 });
  label.moveTo(frame);
  return m.VGroup(frame, label).markNode(true);
}

/** A small padlock: the asset cannot be turned into cash now (usual: DIM, scale 1). */
export function padlock(color: m.Color, scale: number): m.Mobject {
  const body = m
    .RoundedRectangle({ width: 0.26, height: 0.2, cornerRadius: 0.04 })
    .setStroke(color, { width: 2.0, opacity: 1.0 })
    .setFill(color, { opacity: 0.9 });
  const shackle = m
    .Arc({ radius: 0.09, startAngle: 0.0, angle: Math.PI })
    .setStroke(color, { width: 3.0, opacity: 1.0 })
    .nextTo(body, m.UP, { buff: 0.0 });
  return m.VGroup(body, shackle).scale(scale);
}

/** A vertical measuring bracket from `bottom` to `top` at `x` (usual: INK, tick 0.14). */
export function ruler(bottom: number, top: number, x: number, color: m.Color, tick: number): m.Mobject {
  return m.VGroup(
    m.Line([x, bottom], [x, top]).setStroke(color, { width: 2.0, opacity: 1.0 }),
    m.Line([x - tick, bottom], [x + tick, bottom]).setStroke(color, { width: 2.0, opacity: 1.0 }),
    m.Line([x - tick, top], [x + tick, top]).setStroke(color, { width: 2.0, opacity: 1.0 }),
  );
}

/** A sheet of paper with four text lines: a contract or terms (usual: VIOLET, 0.5 x 0.62).
 * Children: page, lines (a group of 4). */
export function document(color: m.Color, width: number, height: number): m.Mobject {
  const page = m
    .Rectangle({ width, height })
    .setStroke(color, { width: 2.0, opacity: 1.0 })
    .setFill(color, { opacity: 0.2 });
  const items = Array.from({ length: 4 }, () =>
    m.Line(m.mul(m.LEFT, width * 0.32), m.mul(m.RIGHT, width * 0.32)).setStroke(color, { width: 1.5, opacity: 1.0 }),
  );
  const lines = m
    .VGroup(...items)
    .arrange(m.DOWN, { buff: height * 0.13 })
    .moveTo(page);
  return m.VGroup(page, lines);
}
