/** Flows: pipe, flowPipe, Stream, rope, travel. */
import { m } from "@beff/lonim";

import { type FiniteNumber, Parsers } from "./parsers.ts";
import { dimOk } from "./palette.ts";

// Rust `f64::rem_euclid`.
const remEuclid = (x: number, mo: number): number => {
  const r = x % mo;
  return r < 0.0 ? r + Math.abs(mo) : r;
};

export interface StreamOptions {
  /** The number of dots. */
  dots: FiniteNumber;
  /** The dot radius. */
  radius: FiniteNumber;
  /** Seconds for a dot to run the path at rate 1. */
  period: FiniteNumber;
  /** The speed factor (0: the dots stand still). */
  rate: FiniteNumber;
}

const STREAM: m.Plain<StreamOptions> = {
  dots: 6,
  radius: 0.07,
  period: 1.6,
  rate: 1.0,
};

interface Flow {
  path: m.Mobject;
  color: m.Color;
  opts: typeof STREAM;
  phase: number;
  visible: boolean;
}

// Places the dots of a stream along its path.
const place = (group: m.Mobject, f: Flow): void => {
  const dots = group.submobjects;
  const n = dots.length;
  dots.forEach((dot, i) => {
    const t = (f.phase + i / n) % 1.0;
    dot.moveTo(f.path.pointFromProportion(t));
    const fade = Math.min(Math.min(t, 1.0 - t) / 0.12, 1.0);
    dot.setOpacity(fade * (f.visible ? 1.0 : 0.0));
  });
};

/** A pipe money flows through (usual: CASH, width 12, opacity 0.25). Animate its stroke
 * width to narrow or widen it. */
export function pipe(start: m.Point, end: m.Point, color: m.Color, width: number, opacity: number): m.Mobject {
  return dimOk(m.Line(start, end).setStroke(color, { width, opacity }));
}

/** A translucent pipe along a polyline (usual: CASH, width 10, opacity 0.25). */
export function flowPipe(points: m.Point[], color: m.Color, width: number, opacity: number): m.Mobject {
  return dimOk(m.Polyline(...points).setStroke(color, { width, opacity }));
}

/** A stream of dots: the methods of `Stream`. */
export type StreamComponent = m.Mobject & {
  /** The group of dots. */
  mob(): m.Mobject;
  /** A new speed factor (0 stops the dots in place). */
  setRate(rate: number): StreamComponent;
  /** Removes the updater: the dots stay where they are. */
  stop(): StreamComponent;
  /** A stream along `points` that carries `share` of this one's flow: that share of the
   * dots, at the same speed. */
  branch(points: m.Point[], share: number): StreamComponent;
  /** Stops and makes invisible (safe to leave in the chapter). */
  hide(): StreamComponent;
};

/** Dots flowing continuously along a polyline while the chapter plays or holds. They fade in
 * and out at the ends. Methods: mob(), setRate(rate) (0 stops the dots in place),
 * stop() (removes the updater; fade the stream out after it), branch(points, share)
 * (a new Stream with that share of the dots), hide() (stops and hides it). */
export function Stream(
  points: m.Point[],
  color: m.Color,
  given: Partial<m.Plain<StreamOptions>> = {},
): StreamComponent {
  const opts = m.options("StreamOpts", given, STREAM, Parsers.StreamOptions);
  const dots = Array.from({ length: opts.dots }, () =>
    m
      .Circle({ radius: opts.radius })
      .setFill(color, { opacity: 1.0 })
      .setStroke(color, { width: 0.0, opacity: 1.0 })
      .named("Dot"),
  );
  const group = m.VGroup(...dots);
  dimOk(group); // dots fade in and out by design
  const flow: Flow = { path: m.Polyline(...points), color, opts: { ...opts }, phase: 0.0, visible: true };
  group.addUpdater(
    (g, dt) => {
      flow.phase = remEuclid(flow.phase + (dt * flow.opts.rate) / flow.opts.period, 1.0);
      place(g, flow);
    },
    { callUpdater: true },
  );
  const self: StreamComponent = m.component("Stream", group, {
    mob: () => group,
    setRate(rate: number) {
      flow.opts.rate = rate;
      return self;
    },
    stop() {
      group.clearUpdaters();
      return self;
    },
    branch(along: m.Point[], share: number) {
      const x = flow.opts.dots * share;
      const rounded = x >= 0 ? Math.round(x) : 0; // `as usize` saturates negatives to 0
      const n = Math.max(rounded, 1);
      return Stream(along, flow.color, { ...flow.opts, dots: n });
    },
    hide() {
      flow.visible = false;
      group.clearUpdaters();
      group.setOpacity(0.0);
      return self;
    },
  });
  return self;
}

/** A line that stays tight between two moving points (usual: LIAB, width 1.5): a depositor
 * tied to a deposit slab. `startFn` and `endFn` are functions that return points. */
export function rope(startFn: () => m.Point, endFn: () => m.Point, color: m.Color, width: number): m.Mobject {
  const l = m.Line(startFn(), endFn()).setStroke(color, { width, opacity: 1.0 });
  l.addUpdater(
    (mo, _dt) => {
      const a = startFn();
      const b = endFn();
      if (m.norm([b[0] - a[0], b[1] - a[1]]) > 1e-3) {
        mo.putStartAndEndOn(a, b);
      }
    },
    { callUpdater: true },
  );
  return l;
}

/** Moves `mob` along a polyline (a chunk of money carried somewhere). Returns an Animation. */
export function travel(mob: m.Mobject, points: m.Point[]): m.Animation {
  return m.MoveAlongPath(mob, m.Polyline(...points));
}
