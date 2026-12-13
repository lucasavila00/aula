// The verdict of the stress bench (stress.ts): from the points of one case, the orders of growth
// of its engine memory, scene bytes and time, along n and along t, and `pass` or the causes of
// its failure. Pure: the runner and stress.test.ts call it.

const MIB = 1024 * 1024;

/** The budgets of each point. */
export const BUDGET = {
  /** Engine memory above `baseline`. */
  memory: 512 * MIB,
  /** Seconds of `renderChapter`. */
  seconds: 60,
} as const;

/** Below these values at ×4, a growth is not judged: the budgets judge the points. */
export const SMALL = { memory: 16 * MIB, scene: 1 * MIB, seconds: 2 } as const;

/** How much more than the order of the case the memory and the scene bytes can grow. */
export const SLACK = 0.3;
/** The largest order of the time, along n and along t. */
export const TIME_ORDER = 1.5;

/** The result of one point. */
export type Outcome =
  | { readonly kind: "ok" }
  /** An error diagnostic (for a point above a limit, the diagnostic of the limit is the pass). */
  | { readonly kind: "diagnostic"; readonly message: string }
  /** A wasm trap or a stack overflow, with its message. */
  | { readonly kind: "trap"; readonly message: string }
  /** The process stopped with no result: its exit code or signal. */
  | { readonly kind: "exit"; readonly message: string }
  | { readonly kind: "timeout" };

/** One case at one `(n, t)`. */
export interface Place {
  readonly n: number;
  /** The length, or 0 for a case with no length. */
  readonly t: number;
  /** True for the point just above the limit of a (b) case. */
  readonly above: boolean;
}

/** One case at one `(n, t)`, measured. The measures are there when the point ran to its end. */
export interface Point extends Place {
  readonly outcome: Outcome;
  /** Engine memory above `baseline`, in bytes. */
  readonly memory?: number | null | undefined;
  /** The most scene bytes of one chapter. */
  readonly scene?: number | null | undefined;
  /** Seconds of `renderChapter`, all chapters. */
  readonly seconds?: number | null | undefined;
  /** Seconds of the three stills of each chapter. */
  readonly stills?: number | null | undefined;
  /** The peak resident memory of the process, in bytes (no budget). */
  readonly rss?: number | null | undefined;
}

/** What a case expects. */
export interface Expected {
  /** The sizes ×1, ×2, ×4. */
  readonly sizes: readonly [number, number, number];
  /** The lengths ×1, ×2, ×4, for a case with a length. */
  readonly lengths?: readonly [number, number, number] | undefined | null;
  /** The order of the memory and the scene bytes along n and along t. */
  readonly order: { readonly n: number; readonly t?: number | undefined | null };
  readonly sceneBudget: number;
  /** The start of the error of the limit, for a (b) case. */
  readonly limit?: string | undefined | null;
}

/** The order of a growth over the last doubling: `log2(at ×4 / at ×2)`, and whether it is judged.
 * A fixed step between ×1 and ×2 is not a growth; a real growth also grows over the last
 * doubling. */
export interface Order {
  readonly value: number;
  readonly judged: boolean;
}

/** The orders of a case along one axis. */
export interface Orders {
  readonly memory?: Order | undefined | null;
  readonly scene?: Order | undefined | null;
  readonly seconds?: Order | undefined | null;
}

export interface Verdict {
  readonly n: Orders;
  readonly t?: Orders | undefined | null;
  /** Empty when the case passes. */
  readonly causes: readonly string[];
}

/** The cause of the failure of `point`, or undefined when it passes. */
export function pointFailure(point: Point, expected: Expected): string | undefined | null {
  const at = `(${String(point.n)}, ${String(point.t)})`;
  const { outcome } = point;
  if (point.above) {
    if (outcome.kind === "diagnostic" && expected.limit != null && outcome.message.includes(expected.limit)) {
      return undefined;
    }
    return `${at} above the limit: ${describe(outcome)}, not the error of the limit`;
  }
  if (outcome.kind !== "ok") return `${at}: ${describe(outcome)}`;
  if ((point.memory ?? 0) > BUDGET.memory)
    return `${at}: engine memory ${mib(point.memory ?? 0)} > ${mib(BUDGET.memory)}`;
  if ((point.scene ?? 0) > expected.sceneBudget) {
    return `${at}: scene ${mib(point.scene ?? 0)} > ${mib(expected.sceneBudget)}`;
  }
  if ((point.seconds ?? 0) > BUDGET.seconds) {
    return `${at}: renderChapter ${(point.seconds ?? 0).toFixed(1)} s > ${String(BUDGET.seconds)} s`;
  }
  return undefined;
}

/** The text of an outcome. */
export function describe(outcome: Outcome): string {
  switch (outcome.kind) {
    case "ok":
      return "ok";
    case "timeout":
      return "timeout";
    default:
      return `${outcome.kind}: ${outcome.message}`;
  }
}

/** `bytes` in MiB, for a message. */
export const mib = (bytes: number): string => `${(bytes / MIB).toFixed(1)} MiB`;

/** The order from `two` (at ×2) to `four` (at ×4) of a measure with the small value `small`. */
function order(
  two: number | undefined | null,
  four: number | undefined | null,
  small: number,
): Order | undefined | null {
  if (two == null || four == null) return undefined;
  // A value of 0 at ×2 (memory equal to the baseline) gives an infinite order when it grows.
  const value = four <= 0 ? 0 : Math.log2(four / Math.max(two, 1e-9));
  return { value, judged: four >= small };
}

/** The orders from the point `two` to the point `four`. */
function orders(two: Point | undefined | null, four: Point | undefined | null): Orders {
  const measured = (p: Point | undefined | null): Point | undefined | null =>
    p?.outcome.kind === "ok" ? p : undefined;
  const a = measured(two);
  const b = measured(four);
  return {
    memory: order(a?.memory, b?.memory, SMALL.memory),
    scene: order(a?.scene, b?.scene, SMALL.scene),
    seconds: order(a?.seconds, b?.seconds, SMALL.seconds),
  };
}

/** The causes of a too fast growth along `axis`. */
function growth(axis: "n" | "t", found: Orders, expected: number | undefined | null): string[] {
  const causes: string[] = [];
  const most = (expected ?? 0) + SLACK;
  for (const measure of ["memory", "scene"] as const) {
    const o = found[measure];
    if (o?.judged === true && o.value > most) {
      causes.push(`${measure} grows with order ${o.value.toFixed(2)} along ${axis} > ${most.toFixed(1)}`);
    }
  }
  const time = found.seconds;
  if (time?.judged === true && time.value > TIME_ORDER) {
    causes.push(`time grows with order ${time.value.toFixed(2)} along ${axis} > ${String(TIME_ORDER)}`);
  }
  return causes;
}

/** The verdict of a case from its points. */
export function verdict(points: readonly Point[], expected: Expected): Verdict {
  const t1 = expected.lengths?.[0] ?? 0;
  const find = (n: number, t: number): Point | undefined | null =>
    points.find((p) => !p.above && p.n === n && p.t === t);
  const [n1, n2, n4] = expected.sizes;
  const alongN = orders(find(n2, t1), find(n4, t1));
  const alongT =
    expected.lengths == null ? undefined : orders(find(n1, expected.lengths[1]), find(n1, expected.lengths[2]));
  const causes = points.flatMap((p) => pointFailure(p, expected) ?? []);
  causes.push(...growth("n", alongN, expected.order.n));
  if (alongT != null) causes.push(...growth("t", alongT, expected.order.t));
  return { n: alongN, t: alongT, causes };
}

/** A point that is not above the limit. */
const plain = (n: number, t: number): Place => ({ n, t, above: false });

/** The points of a case: `(n, t)`, `(2n, t)`, `(4n, t)`, `(n, 2t)`, `(n, 4t)` and `(4n, 4t)`,
 * or the three sizes for a case with no length; then the point above the limit. */
export function pointsOf(
  expected: Expected & { readonly above?: { n: number; t: number } | undefined | null },
): Place[] {
  const [n1, n2, n4] = expected.sizes;
  const all =
    expected.lengths == null
      ? [plain(n1, 0), plain(n2, 0), plain(n4, 0)]
      : [
          plain(n1, expected.lengths[0]),
          plain(n2, expected.lengths[0]),
          plain(n4, expected.lengths[0]),
          plain(n1, expected.lengths[1]),
          plain(n1, expected.lengths[2]),
          plain(n4, expected.lengths[2]),
        ];
  if (expected.above != null) all.push({ ...plain(expected.above.n, expected.above.t), above: true });
  return all;
}
