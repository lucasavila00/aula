/** Flows: pipe, flowPipe, Stream, rope, travel. */
import { m } from "@beff/aula";

// Rust `f64::rem_euclid`.
const remEuclid = (x: number, mo: number): number => {
  const r = x % mo;
  return r < 0.0 ? r + Math.abs(mo) : r;
};

export interface StreamOptions {
  /** The number of dots. */
  dots: number;
  /** The dot radius. */
  radius: number;
  /** Seconds for a dot to run the path at rate 1. */
  period: number;
  /** The speed factor (0: the dots stand still). */
  rate: number;
}

const STREAM: StreamOptions = {
  dots: 6,
  radius: 0.07,
  period: 1.6,
  rate: 1.0,
};

interface Flow {
  path: m.Mobject;
  opts: typeof STREAM;
  phase: number;
  opacity: m.ValueTracker;
}

// Places the dots of a stream along its path.
const place = (group: m.Mobject, f: Flow): void => {
  const dots = group.submobjects;
  const n = dots.length;
  const opacity = f.opacity.getValue();
  dots.forEach((dot, i) => {
    const t = (f.phase + i / n) % 1.0;
    dot.moveTo(f.path.pointFromProportion(t));
    const fade = Math.min(Math.min(t, 1.0 - t) / 0.12, 1.0);
    dot.setOpacity(fade * opacity);
  });
};

/** A pipe money flows through (usual: CASH, width 12, opacity 0.25). Animate its stroke
 * width to narrow or widen it. */
export function pipe(start: m.Point, end: m.Point, color: m.Color, width: number, opacity: number): m.Mobject {
  return m.Line(start, end).setStroke(color, { width, opacity });
}

/** A translucent pipe along a polyline (usual: CASH, width 10, opacity 0.25). */
export function flowPipe(points: m.Point[], color: m.Color, width: number, opacity: number): m.Mobject {
  return m.VMobject().setPointsAsCorners(points).setStroke(color, { width, opacity });
}

/** A stream of dots: the trackers and methods of `Stream`. */
export type StreamComponent = m.Mobject & {
  /** The group of dots. */
  mob(): m.Mobject;
  /** The speed factor that the updater reads (0: the dots stand still). Animate it in a move. */
  rate: m.ValueTracker;
  /** The opacity of the dots that the updater reads (0: hidden). Animate it in a move. */
  opacity: m.ValueTracker;
  /** A stream along `points` that carries `share` of this one's flow: that share of the
   * dots, at the same speed, with its own trackers. */
  branch(points: m.Point[], share: number): StreamComponent;
};

/** Dots flowing continuously along a polyline while the chapter plays or holds. They fade in
 * and out at the ends. The updater runs on the real clock and reads the `rate` and `opacity`
 * trackers. To stop the stream, animate the trackers and remove it:
 * `s.play(stream.rate.animate.setValue(0), stream.opacity.animate.setValue(0)); s.remove(stream);`.
 * `branch(points, share)` gives a new Stream with that share of the dots. */
export function Stream(points: m.Point[], color: m.Color, given: Partial<StreamOptions> = {}): StreamComponent {
  const opts = { ...STREAM, ...given };
  const dots = Array.from({ length: opts.dots }, () => m.Dot(m.ORIGIN, { radius: opts.radius, color }));
  const group = m.VGroup(...dots);
  const rate = m.ValueTracker(opts.rate);
  const opacity = m.ValueTracker(1.0);
  const flow: Flow = { path: m.VMobject().setPointsAsCorners(points), opts, phase: 0.0, opacity };
  group.addUpdater(
    (g, dt) => {
      flow.phase = remEuclid(flow.phase + (dt * rate.getValue()) / opts.period, 1.0);
      place(g, flow);
    },
    { callUpdater: true },
  );
  return Object.assign(group, {
    mob: () => group,
    rate,
    opacity,
    branch(along: m.Point[], share: number) {
      const x = opts.dots * share;
      const rounded = x >= 0 ? Math.round(x) : 0; // `as usize` saturates negatives to 0
      const n = Math.max(rounded, 1);
      return Stream(along, color, { ...opts, rate: rate.getValue(), dots: n });
    },
  });
}

/** A line that stays tight between two moving points (usual: LIAB, width 1.5): a depositor
 * tied to a deposit slab. `startFn` and `endFn` are functions that return points. */
export function rope(startFn: () => m.Point, endFn: () => m.Point, color: m.Color, width: number): m.Mobject {
  const l = m.Line(startFn(), endFn()).setStroke(color, { width, opacity: 1.0 });
  l.addUpdater(
    (mo) => {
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
  return m.MoveAlongPath(mob, m.VMobject().setPointsAsCorners(points));
}
