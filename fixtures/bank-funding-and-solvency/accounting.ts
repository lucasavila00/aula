/** The rule of the bank project for `aula check`: the accounting rule of GUIDE.md. A project adds
 * a rule of its own domain in this way: a `Rule` in the `rules` of its theme, beside the rules of
 * the method (index.ts), and its id and options in `RuleOptions` for the types. */
import type { NoOptions, Rule } from "@beff/aula";

declare module "@beff/aula" {
  interface RuleOptions {
    "bank-accounting-cash": NoOptions;
  }
}

/** Note words that say that cash leaves a balance sheet. */
const CASH_OUT = /\bcash\b[^;,.]*\b(drains?|drops?|leaves?|thins?|empties|shrinks?|runs out)\b/;
/** Note words that name the liability or equity side of a balance sheet. */
const OTHER_SIDE = ["deposit", "slab", "liabilit", "equity", "cushion", "funding"];

/** `bank-accounting-cash`: when cash leaves, a note of the same paragraph shows the equal change
 * of a liability or of equity. */
export const accounting: Rule<NoOptions> = {
  summary: "A paragraph says that cash leaves and no liability or equity changes.",
  options: {},
  create: () => ({
    paragraph(p, _, report) {
      const notes = p.moves.map((move) => move.note.toLowerCase());
      const out = p.moves.find((move) => CASH_OUT.test(move.note.toLowerCase()));
      if (out === undefined || notes.some((note) => OTHER_SIDE.some((word) => note.includes(word)))) return;
      report({
        message:
          "cash leaves and no liability or equity changes in this paragraph: show the equal change (the accounting rule of the bank project's GUIDE.md)",
        at: out.place,
      });
    },
  }),
};
