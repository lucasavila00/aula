import { m, defineChapter } from "@beff/lonim";
import { kit } from "example-kit";
const README = "packages/lonim/README.md";

export default defineChapter({
  heading: "A bank in two columns",
  metaphor: "the bank as a two-column balance sheet.",
  body: (c) => {
    const LOANS = [kit.row("loans", 60, kit.ASSET)];
    const DEPOSITS = [kit.row("deposits", 45, kit.LIAB)];

    const sheet = kit.BalanceSheet([], [], {
      unit: 0.07,
      center: [0, 0.2],
      width: 3,
      gap: 0.5,
      headers: false,
    });
    c.add(sheet);

    kit.paragraph(c, {
      sources: [README],
      mechanism: "what a bank owns stands on the left, what it owes on the right.",
      labels: ["loans", "deposits", "equity"],
    });
    c.say("A bank owns loans. On the other side,");
    c.show("the loans block rises on the left, matched by gold equity on the right");
    c.play(sheet.to({ assets: LOANS }), { runTime: 0.8 });
    c.say("it owes deposits.");
    c.show("a deposits block slides under the equity, which shrinks to the gap above it");
    c.play(sheet.to({ assets: LOANS, liabilities: DEPOSITS }), { runTime: 0.8 });

    kit.paragraph(c, {
      sources: ["recap"],
      mechanism: "equity is the difference between the columns.",
      labels: ["loans", "deposits", "equity"],
    });
    c.say("So");
    c.say("equity is the gap between them.");
    c.show("the gold equity block pulses");
    c.play(m.Indicate(sheet.block("equity")), { runTime: 0.8 });
  },
});
