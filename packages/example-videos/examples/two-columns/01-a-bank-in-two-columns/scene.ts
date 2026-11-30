import { Indicate, defineScene } from "@beff/lonim";
import { ASSET, BalanceSheet, LIAB, row } from "example-kit";
const README = "packages/lonim/README.md";

export default defineScene(
  {
    heading: "A bank in two columns",
    metaphor: "the bank as a two-column balance sheet.",
  },
  (s) => {
    const LOANS = [row("loans", 60, ASSET)];
    const DEPOSITS = [row("deposits", 45, LIAB)];

    const sheet = BalanceSheet([], [], {
      unit: 0.07,
      center: [0, 0.2],
      width: 3,
      gap: 0.5,
      headers: false,
    });
    s.add(sheet);

    s.paragraph({
      sources: [README],
      mechanism: "what a bank owns stands on the left, what it owes on the right.",
      labels: ["loans", "deposits", "equity"],
    });
    s.say("A bank owns loans. On the other side,");
    s.show("the loans block rises on the left, matched by gold equity on the right");
    s.play(sheet.to({ assets: LOANS }), { runTime: 0.8 });
    s.say("it owes deposits.");
    s.show("a deposits block slides under the equity, which shrinks to the gap above it");
    s.play(sheet.to({ assets: LOANS, liabilities: DEPOSITS }), { runTime: 0.8 });

    s.paragraph({
      sources: ["recap"],
      mechanism: "equity is the difference between the columns.",
      labels: ["loans", "deposits", "equity"],
    });
    s.say("So");
    s.say("equity is the gap between them.");
    s.show("the gold equity block pulses");
    s.play(Indicate(sheet.block("equity")), { runTime: 0.8 });
  },
);
