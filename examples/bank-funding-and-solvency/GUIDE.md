# The guide of the bank project

This is the project guide of `bank-funding-and-solvency`: the worked example of a project guide. It adds the rules of one subject, banks and money, to the rules of the aula method ([RULES.md](../../packages/aula-method/RULES.md)). The project skill ([example-video](../skills/example-video/SKILL.md)) tells when to read it.

A rule here adds to RULES.md. A rule that replaces a rule of RULES.md names it. This guide replaces none.

## Colours

Each colour keeps one meaning in every chapter (RULES.md, Storyboards 5). The kit's `palette.ts` has the values.

| Colour | Name | Meaning |
| --- | --- | --- |
| teal | `ASSET` | assets, inflows, protected or safe |
| blue | `LIAB` | liabilities, claims, money owed |
| amber | `EQUITY` | equity, ownership, margins, emphasis |
| red | `LOSS` | losses, danger, shortfalls |
| green | `CASH` | cash, liquidity, new money |
| violet | `VIOLET` | rules, contracts, institutions, counterparties. Not companies. |

A measured loss or shortfall is a solid red outline with a faint red fill (`LOSS_FILL`), not a dashed outline. Dashes are only for views (RULES.md, Pictures 6).

## The accounting rule

This rule adds to RULES.md, Pictures 5 (the picture obeys its own arithmetic).

- On a balance sheet, each cash outflow removes an equal liability (withdrawals decrease deposits) or an equal amount of equity (losses). Each cash inflow adds one. The project's `paragraph` ([paragraph.ts](./paragraph.ts)) reports a paragraph where cash leaves and no note changes a liability or equity.
- A fire sale or a pawn gives less cash than the value of the asset. Equity absorbs the difference.
- If cash drains and nothing else moves, the picture says that equity decreased. If the narration says that equity does not change, the geometry shows no change.
- A payment that includes repayment decreases the debt by exactly that part. Draw interest as a separate part of the payment.
- Zero equity is a cap of zero height. A hole appears only below the liabilities line.
- Block sizes are schematic units, with a `kit.note("schematic units")` (RULES.md, Pictures 7). Only the figures that the narration speaks are data.

## Named institutions

If the sources explain a mechanism in general (fire sales, the loss loop), draw it on an unnamed bank. Put a name on the picture only for what the sources say happened to that institution. A summary can compress who did what: before you draw such a sentence as a mechanism for everyone, read the fuller source and draw only the actors that it names. Do not draw outcomes that the sources do not state. For example, do not show shareholders wiped out when the sources say only that they were excluded from protection.

## Kit components

- A recap uses `kit.recap(...)`. It scales each object to fill an equal panel. `columns: [2, 1]` stacks wide pictures.
- A balance sheet is `kit.BalanceSheet(...)`. A regulator, a court or management is a figure or a box that acts on it: it pushes, cuts, routes or pays.

## Examples from the first project

| Narration | Bad | Good |
| --- | --- | --- |
| "New financing can sustain payments without repairing losses" | Three pills: "new financing" → "payments made", "loss still there" | A bank reservoir with a cash level and a visible hole in its asset side. A financing pipe refills cash while payment streams drain it. The hole stays exactly the same size all the time. |
| "A new deposit adds cash and an equal repayment obligation, leaving equity unchanged" | (kept) Balance-sheet columns: the cash block and the deposits block both grow by 15; the equity block does not move | The same: use this as the model. The mechanism is in the geometry. |
| "Illiquidity: cash is insufficient to meet payments when due, even if assets exceed liabilities" | Bars "cash now" / "due now" and the sentence "assets 100 > owed 90, solvent on paper" | The balance sheet is solvent (the assets stack is taller than the liabilities), but its cash slice is thin. A queue of payments due arrives. The cash slice runs out while the loan blocks stay locked. |
| "Withdrawals can force sales that realize losses, weaken capital and reinforce repayment fears" | A ring of five red labels connected by arrows | Depositors leave → cash drains → the bank sells loans at a discount (the sale price is visibly smaller than the block) → the equity cushion absorbs the gap → more depositors leave, faster. The loop is the animation. |
| "Reported capital ratios establish neither immediate cash availability nor continued private funding" | "14%" with the words "cash for today? not shown" | A healthy equity cushion beside the cash slice of the same bank, which withdrawals empty. The cushion stays thick while the cash goes to zero. |
| "Coverage depends on … other deposits already held in the same category at each destination" | (mostly kept) A balance split into capped slots; one slot already partly filled overflows in red | The same, without the sentences. The overflow is the point. |
| "Contractual provisions do not settle whether their application was lawful" | Two question boxes with "≠" | The written-down claim stays erased. A separate court track runs beside it. Appeals enter the court, and their outcome stays open (an empty slot). The write-down itself does not change. |
