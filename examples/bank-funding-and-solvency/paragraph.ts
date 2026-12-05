/** The paragraph of the bank project: the checks of the aula method, and one domain check, the
 * accounting rule of GUIDE.md. A project extends the method's checks in this way: it passes a
 * check that adds its own findings. */
import { paragraph as row, type ParagraphNotes } from "@beff/aula-method";
import type { CheckedParagraph, Finding, Row } from "@beff/aula";

/** Note words that say that cash leaves a balance sheet. */
const CASH_OUT = /\bcash\b[^;,.]*\b(drains?|drops?|leaves?|thins?|empties|shrinks?|runs out)\b/;
/** Note words that name the liability or equity side of a balance sheet. */
const OTHER_SIDE = ["deposit", "slab", "liabilit", "equity", "cushion", "funding"];

/** The accounting rule: when cash leaves, a note of the same paragraph shows the equal change
 * of a liability or of equity. */
function accounting(p: CheckedParagraph): Finding[] {
  const notes = p.moves.map((move) => move.note.toLowerCase());
  const out = p.moves.find((move) => CASH_OUT.test(move.note.toLowerCase()));
  if (out === undefined || notes.some((note) => OTHER_SIDE.some((word) => note.includes(word)))) return [];
  return [
    {
      code: "bank-accounting-cash",
      message:
        "cash leaves and no liability or equity changes in this paragraph: show the equal change (the accounting rule of the bank project's GUIDE.md)",
      at: out.place,
    },
  ];
}

/** ``paragraph`mechanism`({ sources })``: a paragraph with its notes, the method's
 * checks and the accounting rule. */
export function paragraph(strings: TemplateStringsArray): (notes: Omit<ParagraphNotes, "mechanism">) => Row {
  const method = row(strings);
  return (notes) => method(notes, (p) => accounting(p));
}
