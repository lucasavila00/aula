import { AulaVideo, m, say } from "@beff/aula";
import { theme } from "example-kit";
import { accounting } from "./accounting.ts";
import aBankInTwoColumns from "./a-bank-in-two-columns.ts";
import howARunFeedsItself from "./how-a-run-feeds-itself.ts";
import insuredUpToALine from "./insured-up-to-a-line.ts";
import whoAbsorbsTheLoss from "./who-absorbs-the-loss.ts";
import theContractAndTheCourt from "./the-contract-and-the-court.ts";

export default AulaVideo({
  id: "bank-funding-and-solvency",
  music: false,
  title: say`Bank Funding and Solvency`,
  theme: { ...theme, ruleSet: [accounting] },
  storyboard: `Script: \`scripts/bank-funding-and-solvency.md\`. Colours keep their kit meanings: assets teal, liabilities blue, equity gold, cash light green, losses red, outside actors violet.

Accounting rule for every balance sheet: each cash outflow removes an equal liability slab (withdrawals, repayments, unrenewed funding), each cash inflow adds one (new deposits, emergency liquidity), and equity changes only through losses (fire-sale discounts, falling loan or bond values).`,
  thumbnail: (theme) => m.Text("Bank", { fontSize: 96, color: theme.picture.accent }),
  chapters: [aBankInTwoColumns, howARunFeedsItself, insuredUpToALine, whoAbsorbsTheLoss, theContractAndTheCourt],
});
