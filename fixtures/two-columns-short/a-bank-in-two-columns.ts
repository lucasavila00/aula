import { m, AulaChapter, paragraph, say, show } from "@beff/aula";
import { kit } from "../../examples/example-kit/index.ts";

export default AulaChapter({
  id: "a-bank-in-two-columns",
  heading: say`A bank in two columns`,
  metaphor: "the bank as a two-column balance sheet.",
  camera: "drift",
  timeline: () => {
    const LOANS = [kit.row("loans", 60, kit.ASSET)];
    const DEPOSITS = [kit.row("deposits", 45, kit.LIAB)];

    const sheet = kit.BalanceSheet([], [], {
      unit: 0.07,
      center: [0, 0.2],
      width: 3,
      gap: 0.5,
      headers: false,
    });

    return [
      paragraph(),
      say`A bank owns loans. On the other side,`,
      show`the loans block rises on the left, matched by gold equity on the right``25%`((s) => {
        s.add(sheet);
        s.play(sheet.to({ assets: LOANS }));
      }),
      say`it owes deposits.`,
      show`a deposits block slides under the equity, which shrinks to the gap above it``25%`((s) => {
        s.play(sheet.to({ assets: LOANS, liabilities: DEPOSITS }));
      }),

      paragraph(),
      say`So`,
      say`the gap between them is equity.`,
      show`the gold equity block pulses``25%`((s) => {
        s.play(m.Indicate(sheet.block("equity")));
      }),
    ];
  },
});
