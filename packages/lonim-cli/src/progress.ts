// Elapsed time and an estimate of the time left.

/** Rounds half to even, as Rust's `round_ties_even`. */
export function roundEven(x: number): number {
  const r = Math.round(x);
  return Math.abs(x % 1) === 0.5 && r % 2 !== 0 ? r - 1 : r;
}

/** `n` with at least two digits. */
export const two = (n: number): string => String(n).padStart(2, "0");

/** `m:ss`, or `h:mm:ss` from one hour. */
export function clock(seconds: number): string {
  const total = roundEven(seconds);
  const minutes = Math.trunc(total / 60);
  const secs = total % 60;
  const hours = Math.trunc(minutes / 60);
  return hours > 0 ? `${String(hours)}:${two(minutes % 60)}:${two(secs)}` : `${String(minutes)}:${two(secs)}`;
}

/** Progress through `total` units of work (audio seconds), started at `started` (seconds). The
 * estimate assumes the remaining work goes at the rate of the work done so far. */
export class Progress {
  readonly total: number;
  readonly started: number;
  done = 0;

  constructor(total: number, started: number) {
    this.total = total;
    this.started = started;
  }

  /** Records `amount` more units done. */
  advance(amount: number): void {
    this.done += amount;
  }

  /** `[<elapsed> elapsed, <left> left] <text>` at time `now` (seconds). */
  line(now: number, text: string): string {
    const elapsed = now - this.started;
    let left: string;
    if (this.done >= this.total) left = "0:00";
    else if (this.done > 0) left = clock((elapsed / this.done) * (this.total - this.done));
    else left = "?";
    return `[${clock(elapsed)} elapsed, ${left} left] ${text}`;
  }
}
