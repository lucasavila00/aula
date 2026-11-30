/** The paragraph of the example kit: the checks of the lonim method, and one domain check, the
 * accounting rule of GUIDE.md. A project kit extends the method's checks in this way: it calls
 * `findings` and adds its own findings. */
import { findings, paragraph as row, type ParagraphNotes } from "@beff/lonim-method";
import type { CheckedParagraph, Finding, Row } from "@beff/lonim";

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
      message:
        "cash leaves and no liability or equity changes in this paragraph: show the equal change (the accounting rule of the example kit's GUIDE.md)",
      at: out.place,
    },
  ];
}

/** A paragraph with its notes: the method's checks and the accounting rule. */
export function paragraph(notes: ParagraphNotes): Row {
  return row(notes, (p, chapter) => [...findings(p, chapter, notes), ...accounting(p)]);
}
