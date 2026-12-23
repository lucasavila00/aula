import { AulaVideo, say } from "@beff/aula";
import { theme } from "../../examples/example-kit/index.ts";
import { accounting } from "./accounting.ts";

export default AulaVideo({
  id: "bank-funding-and-solvency",
  music: false,
  title: say`Bank Funding and Solvency`,
  theme: { ...theme, rules: { "bank-accounting-cash": accounting } },
  storyboard: `Script: \`scripts/bank-funding-and-solvency.md\`. Colours keep their kit meanings: assets teal, liabilities blue, equity gold, cash light green, losses red, outside actors violet.

Accounting rule for every balance sheet: each cash outflow removes an equal liability slab (withdrawals, repayments, unrenewed funding), each cash inflow adds one (new deposits, emergency liquidity), and equity changes only through losses (fire-sale discounts, falling loan or bond values).`,
  thumbnail: () => import("./thumbnail.ts"),
  chapters: [
    () => import("./a-bank-in-two-columns.ts"),
    () => import("./how-a-run-feeds-itself.ts"),
    () => import("./insured-up-to-a-line.ts"),
    () => import("./who-absorbs-the-loss.ts"),
    () => import("./the-contract-and-the-court.ts"),
  ],
});
