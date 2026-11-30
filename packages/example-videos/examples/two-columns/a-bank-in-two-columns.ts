import { m, defineChapter, say, show } from "@beff/lonim";
import { kit } from "example-kit";
const README = "packages/lonim/README.md";

export default defineChapter({
  heading: "A bank in two columns",
  metaphor: "the bank as a two-column balance sheet.",
  rows: () => {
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
      kit.paragraph({
        sources: [README],
        mechanism: "what a bank owns stands on the left, what it owes on the right.",
        labels: ["loans", "deposits", "equity"],
      }),
      say("A bank owns loans. On the other side,"),
      show("the loans block rises on the left, matched by gold equity on the right", (s) => {
        s.add(sheet);
        s.play(sheet.to({ assets: LOANS }), { runTime: 0.8 });
      }),
      say("it owes deposits."),
      show("a deposits block slides under the equity, which shrinks to the gap above it", (s) => {
        s.play(sheet.to({ assets: LOANS, liabilities: DEPOSITS }), { runTime: 0.8 });
      }),

      kit.paragraph({
        sources: ["recap"],
        mechanism: "equity is the difference between the columns.",
        labels: ["loans", "deposits", "equity"],
      }),
      say("So"),
      say("equity is the gap between them."),
      show("the gold equity block pulses", (s) => {
        s.play(m.Indicate(sheet.block("equity")), { runTime: 0.8 });
      }),
    ];
  },
});
