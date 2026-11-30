/**
 * The example palette. A userspace kit picks its own colours; these serve only the example
 * projects. Each colour keeps one meaning in every example:
 *
 * - ASSET  teal: assets, inflows, protected or safe.
 * - LIAB   blue: liabilities, claims, money owed.
 * - EQUITY amber: equity, ownership, margins, emphasis.
 * - LOSS   red: losses, danger, shortfalls, "no".
 * - CASH   green: cash, liquidity, new money.
 * - VIOLET purple: rules, contracts, institutions, counterparties.
 * - INK / DIM: neutral and secondary text; FAINT: faint frames; BG: the background.
 *
 * LOSS_FILL is the fill opacity of a measured loss or shortfall: a solid LOSS outline
 * with a faint LOSS fill, not a dashed outline.
 *
 * Also here: `exempt(mob)` and `dimOk(mob)`, the two audit marks that kit and chapters use.
 */
import type { m } from "@beff/lonim";

/** The background. */
export const BG = "#11151B";

/** Neutral text and lines. */
export const INK = "#EEEAE2";

/** Secondary text. */
export const DIM = "#808C98";

/** Faint frames. */
export const FAINT = "#3C4651";

/** Teal: assets, inflows, protected or safe. */
export const ASSET = "#52B69C";

/** Blue: liabilities, claims, money owed. */
export const LIAB = "#5C8DDA";

/** Amber: equity, ownership, margins, emphasis. */
export const EQUITY = "#EBB24C";

/** Red: losses, danger, shortfalls, "no". */
export const LOSS = "#E4635D";

/** Green: cash, liquidity, new money. */
export const CASH = "#A8DB7D";

/** Purple: rules, contracts, institutions, counterparties. */
export const VIOLET = "#AA8DE2";

/** The chrome the engine draws (title card, chapter card, docked heading). The root
 * package.json names this package as the "theme" of the lonim config. */
export const theme: m.Theme = {
  background: BG,
  heading: INK,
  accent: EQUITY,
  docked: DIM,
  headingSize: 52,
  kickerSize: 20,
  dockedSize: 24,
  numberSize: 16,
};

/** Fill opacity of a measured loss or shortfall (faint red fill, solid outline, not dashed). */
export const LOSS_FILL = 0.12;

/** Marks structural text (titles, chapter labels) as exempt from the label rules. Returns `mob`. */
export function exempt<T extends m.Mobject>(mob: T): T {
  return mob.markExempt();
}

/** Marks an object as intentionally translucent (a pipe, a background frame): the
 * engine's ghost check ignores it. Returns `mob`. */
export function dimOk<T extends m.Mobject>(mob: T): T {
  return mob.markDimOk();
}
