// Rounding and the numbers that commands print.

/** Rounds half to even, as Rust's `round_ties_even`. */
export function roundEven(x: number): number {
  const r = Math.round(x);
  return Math.abs(x % 1) === 0.5 && r % 2 !== 0 ? r - 1 : r;
}

/** `n` with at least two digits. */
export const two = (n: number): string => String(n).padStart(2, "0");
