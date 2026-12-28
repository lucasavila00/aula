// Script: `scripts/bank-funding-and-solvency.md`. Colours keep their kit meanings: assets teal, liabilities blue, equity gold, cash light green, losses red, outside actors violet.
//
// Accounting rule for every balance sheet: each cash outflow removes an equal liability slab (withdrawals, repayments, unrenewed funding), each cash inflow adds one (new deposits, emergency liquidity), and equity changes only through losses (fire-sale discounts, falling loan or bond values).
import { AulaThumbnail, m } from "@beff/aula";

export default AulaThumbnail((theme) => m.Text("Bank", { fontSize: 96, color: theme.picture.accent }));
