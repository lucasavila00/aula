// The order of two versions of aula (#1651): three numbers, compared as numbers.

/** The three numbers of `version` (`0.33.0`), or nothing for a version of another form. */
function numbers(version: string): readonly [number, number, number] | undefined | null {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  if (match == null) return undefined;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/** `a` is higher than `b`: both are three numbers, compared as numbers. A version of another
 * form is never higher. */
export function newer(a: string, b: string): boolean {
  const x = numbers(a);
  const y = numbers(b);
  if (x == null || y == null) return false;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
}
