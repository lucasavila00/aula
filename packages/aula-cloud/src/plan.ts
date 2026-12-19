// What `aula-cloud deploy --dry-run` prints: what `deploy` would do, against the .aula-cloud/ of
// the last run, and the diff of its wrangler.jsonc. Each run writes the version of this package
// into the first line of wrangler.jsonc.

/** The first line of wrangler.jsonc, with the version of this package. */
export const header = (version: string): string =>
  `// @beff/aula-cloud ${version} writes this file on each run of aula-cloud: do not edit it.\n`;

/** The version of this package that wrote `wrangler` (the text of a wrangler.jsonc), or null. */
export const writtenBy = (wrangler: string): string | null | undefined =>
  /^\/\/ @beff\/aula-cloud (\S+) writes this file/.exec(wrangler)?.[1];

/** Compares two versions of aula, by their numbers. */
export const byVersion = (a: string, b: string): number => a.localeCompare(b, "en", { numeric: true });

const lines = (text: string): string[] => (text === "" ? [] : text.replace(/\n$/, "").split("\n"));

/** The lines that differ between `from` and `to`, each with "- " or "+ ", in the order of the
 * files (a diff of their longest common subsequence of lines). */
export function lineDiff(from: string, to: string): string[] {
  const a = lines(from);
  const b = lines(to);
  // common[i * width + j]: the length of the longest common subsequence of a[i..] and b[j..].
  const width = b.length + 1;
  const common = new Uint32Array((a.length + 1) * width);
  const at = (i: number, j: number): number => common[i * width + j] ?? 0;
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      common[i * width + j] = a[i] === b[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
    }
  }
  const out: string[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      i++;
      j++;
    } else if (j < b.length && (i === a.length || at(i, j + 1) >= at(i + 1, j))) {
      out.push(`+ ${b[j] ?? ""}`);
      j++;
    } else {
      out.push(`- ${a[i] ?? ""}`);
      i++;
    }
  }
  return out;
}

/** What `deploy` would do. */
export interface Plan {
  /** The version of the last run, or null on the first run. */
  readonly from: string | null | undefined;
  readonly to: string;
  /** The players that the last run did not have. */
  readonly players: readonly string[];
  /** The hosted files to copy into R2: those of the new players that the other players do not have. */
  readonly hosted: number;
  readonly language: string;
  /** The D1 migrations that the last run did not have. */
  readonly migrations: readonly string[];
  /** The diff of wrangler.jsonc against the last run. */
  readonly diff: readonly string[];
}

export const count = (n: number, one: string): string => `${String(n)} ${one}${n === 1 ? "" : "s"}`;

/** The text of `deploy --dry-run`. */
export function planText(plan: Plan): string {
  const run = plan.from == null ? `${plan.to} (first run, ` : `${plan.from} → ${plan.to} (`;
  const migrations = plan.migrations.length === 0 ? "" : `: ${plan.migrations.join(", ")}`;
  return [
    `aula-cloud ${run}.aula-cloud/, nothing deployed)`,
    `  players     ${plan.players.length === 0 ? "no new player" : plan.players.map((one) => `+ ${one}`).join(" ")}`,
    `  R2          ${count(plan.hosted, "hosted file")} of ${plan.language} to copy`,
    `  D1          ${count(plan.migrations.length, "migration")} to apply${migrations}`,
    "--- wrangler.jsonc",
    ...(plan.diff.length === 0 ? ["  no change"] : plan.diff),
  ].join("\n");
}
