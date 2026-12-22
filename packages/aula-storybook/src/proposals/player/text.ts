// The text of the video "Bank Funding and Solvency", as the player shows it: the paragraphs of the
// article, and the caption blocks of the third chapter with their times.

/** The paragraphs of each chapter, in order. */
export const PARAGRAPHS: readonly (readonly string[])[] = [
  [
    "Picture a bank as two columns. The left column holds what the bank owns, mostly loans, with a slice of cash on top. The right column holds what the bank owes, the deposits that it must repay to its customers.",
    "The gap at the top of the right-hand column is equity. It equals what the bank owns minus what it owes. It is the cushion that absorbs losses.",
    "When a customer deposits fifteen dollars in cash at the bank, cash grows by fifteen, and so does what the bank owes. Both columns rise together. The cushion stays exactly the same.",
    "A bank can face three kinds of trouble, and the first is funding pressure. The money flowing in becomes harder or more expensive to raise and to keep.",
    "The second is illiquidity. Payments fall due, and the cash slice runs out, even though the loans still outweigh everything the bank owes.",
    "The third is insolvency. Losses eat into the loans until the left column is shorter than what the bank owes. New deposits can keep payments flowing for a while. They pass through the cash slice and straight out. The hole stays the same size.",
  ],
  [
    "In mid-March twenty twenty-three, the host turned to Credit Suisse. He pointed out that a bank serving wealthy clients does not need a mass panic. A dozen worried clients can pull their own money, their companies' money, and tell their friends to follow.",
    "Every withdrawal takes cash out of the left column, and the deposits shrink by an equal amount. Watch the cushion. It rides down, but it keeps its thickness. What runs out first is cash.",
    "Short of cash, a bank may have to sell loans quickly, below their value. That difference is a real loss, and it comes straight out of the cushion. A thinner cushion frightens more depositors, so the loop turns faster.",
    "The host's second point was isolation. He reported that rivals were limiting their dealings with Credit Suisse, among them Deutsche Bank and Société Générale. Funding that lenders do not renew drains cash from any bank, just like a departing customer.",
    "Emergency money can refill a bank's cash slice and stop the forced sales. But it cannot repair the loss already taken, or make customers and lenders stay.",
    "For Credit Suisse, the host doubted that about fifty-four billion dollars of emergency liquidity could overcome the collapse in confidence.",
    "A strong capital figure does not settle this. In July twenty twenty-two, Credit Suisse reported a core capital ratio of thirteen and a half percent. A ratio measures the cushion. It does not show today's cash, or whether lenders will keep lending.",
  ],
  [
    "In March twenty twenty-three, the FDIC's standard insurance covered American deposits up to two hundred and fifty thousand dollars. The limit applied per depositor, per insured bank, per ownership category. Above that line, money was uninsured.",
    "Uninsured balances give large depositors a reason to leave first and wait for answers later.",
    "The host uses a bank. That bank raised its advertised coverage from two hundred and fifty thousand to five million dollars per account. It did this by spreading deposits across a network of banks.",
    "These deposit networks split one large balance into pieces at many banks, each under that bank's own limit. The money spreads out, and no bank's limit rises.",
    "Silicon Valley Bank showed what that line meant in a real bank run. Its uninsured depositors ran, and its cash drained. Regulators closed it on the tenth of March. A Federal Reserve review later named interest-rate and liquidity risks, and failures by management and supervisors.",
    "On the twelfth of March, the authorities announced that they would protect all of its depositors, above the line as well. The protection excluded its shareholders.",
    "That rescue covered one failed bank. It did not create an ordinary right to unlimited insurance anywhere else.",
  ],
  [
    "The host set out his simplified order of claims in a bank. Depositors come first, then other debt, then bondholders, and shareholders last, with whatever is left. Protecting depositors is not the same as protecting investors.",
    "His example was General Motors after two thousand eight. The business survived a restructuring. That restructuring cancelled the old shares, and their holders received nothing.",
    "Before the decisive weekend, the host argued for breaking Credit Suisse up. His plan gave its strategic Swiss businesses to UBS, and other viable parts to outside buyers. He warned that a wholesale takeover would leave Switzerland with an even larger concentration of banking risk.",
    "The Swiss supervisor is FINMA. On the nineteenth of March, it approved a takeover of the whole bank by UBS. The approval came with extraordinary public support and arrangements to keep banking services running without interruption.",
    "Credit Suisse had bonds called Additional Tier One, or AT1, ranked below Tier 2. FINMA wrote about sixteen billion francs of them down to zero. It invoked emergency legislation and a viability-event clause in their contracts.",
    "The write-down spared the Tier Two bonds. The order of claims did not decide this on its own. The AT1 bonds carried a loss trigger in their own contract.",
  ],
  [
    "The host's lesson was to read the prospectus before buying. In his account, holders had accepted a contingency clause that could send the bonds to zero, and had agreed not to sue. He contrasted them with Argentine bondholders who held out and sued.",
    "The clause was real, and FINMA invoked it. But the host's claim about the court was too categorical. In May twenty twenty-three, a court recorded about two hundred and thirty appeals from investors.",
    "Those appeals showed only that the door was open. They did not show that the investors would win, or that the write-down was unlawful. Accepting a loss clause does not remove every way to contest how it was applied.",
    "Cash, solvency and protection are separate questions. Lost confidence can drain the cash while the cushion still looks thick. A rescue of the bank can still leave its investors with nothing.",
  ],
];

/** The caption blocks of "Insured up to a line": the time and the text of each. */
export const CUES: readonly (readonly [at: string, text: string])[] = [
  ["3:22", "Insured up to a line."],
  ["3:24", "In March twenty twenty-three,"],
  ["3:26", "the FDIC's standard insurance covered American deposits up to two hundred and fifty"],
  ["3:31", "thousand dollars."],
  ["3:33", "The limit applied per depositor, per insured bank, per ownership category."],
  ["3:39", "Above that line, money was uninsured."],
  ["3:43", "Uninsured balances give large depositors a reason to leave first and wait for answers"],
  ["3:48", "later."],
  ["3:51", "The host uses a bank."],
  ["3:53", "That bank raised its advertised coverage from two hundred and fifty thousand to five million"],
  ["3:58", "dollars per account."],
  ["4:00", "It did this by spreading deposits across a network of banks."],
  ["4:05", "These deposit networks split one large balance into pieces at many banks,"],
  ["4:10", "each under that bank's own limit."],
  ["4:12", "The money spreads out, and no bank's limit rises."],
  ["4:17", "Silicon Valley Bank showed what that line meant in a real bank run."],
  ["4:22", "Its uninsured depositors ran, and its cash drained."],
  ["4:27", "Regulators closed it on the tenth of March."],
  ["4:30", "A Federal Reserve review later named interest-rate and liquidity risks,"],
  ["4:35", "and failures by management and supervisors."],
  ["4:39", "On the twelfth of March,"],
  ["4:41", "the authorities announced that they would protect all of its depositors,"],
  ["4:45", "above the line as well."],
  ["4:47", "The protection excluded its shareholders."],
  ["4:51", "That rescue covered one failed bank."],
  ["4:54", "It did not create an ordinary right to unlimited insurance anywhere else."],
];
