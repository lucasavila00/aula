// Rounding and the progress counts of a command.

/** Rounds half to even, as Rust's `round_ties_even`. */
export function roundEven(x: number): number {
  const r = Math.round(x);
  return Math.abs(x % 1) === 0.5 && r % 2 !== 0 ? r - 1 : r;
}

/** `n` with at least two digits. */
export const two = (n: number): string => String(n).padStart(2, "0");

/** Progress through `total` items: `[<done>/<total>] <text>`. */
export class Progress {
  readonly total: number;
  done = 0;

  constructor(total: number) {
    this.total = total;
  }

  /** Records one more item done. */
  advance(): void {
    this.done += 1;
  }

  /** `[<done>/<total>] <text>`. */
  line(text: string): string {
    return `[${String(this.done)}/${String(this.total)}] ${text}`;
  }
}
