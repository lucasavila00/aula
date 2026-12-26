/** Flows: pipe, flowPipe, Stream, rope, travel. */
import { m } from "@beff/aula";

export interface StreamOptions {
  /** The number of dots. */
  dots: number;
  /** The dot radius. */
  radius: number;
  /** Seconds for a dot to run the path. */
  period: number;
}

const STREAM: StreamOptions = {
  dots: 6,
  radius: 0.07,
  period: 1.6,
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

/** A stream of dots, with the methods of `Stream`. */
export type StreamComponent = m.Mobject & {
  /** A stream along `points` that carries `share` of this one's flow: that share of the
   * dots, at the same speed. */
  branch(points: m.Point[], share: number): StreamComponent;
};

/** Dots that go along a polyline again and again: a group with one loop for each dot (`m.Loop`).
 * The chapter adds it or fades it in, and ends it with `s.play(m.FadeOut(stream))`.
 * For another speed or number of dots, make a new `Stream` and change one for the other.
 * `branch(points, share)` gives a new Stream with that share of the dots. */
export function Stream(points: m.Point[], color: m.Color, given: Partial<StreamOptions> = {}): StreamComponent {
  const opts = { ...STREAM, ...given };
  const path = m.VMobject().setPointsAsCorners(points);
  const dots = Array.from({ length: opts.dots }, (_, index) => {
    const dot = m.Dot(path.getStart(), { radius: opts.radius, color });
    const alongThePath = m.MoveAlongPath(dot, path, { runTime: opts.period, rateFunc: m.linear });
    return m.Loop(alongThePath, { startAt: index / opts.dots });
  });
  return Object.assign(m.VGroup(...dots), {
    branch: (along: m.Point[], share: number) =>
      Stream(along, color, { ...opts, dots: Math.max(Math.round(opts.dots * share), 1) }),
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
