// The paragraphs of the video of the happy path (`fixtures/bank-funding-and-solvency`), as the page of the video
// gets them from the server: the text of each paragraph in the text file of its build, and its time in the play file
// (`player-site/videos/` of build-player-site.ts).
import type { VideoParagraph } from "../../../aula-cloud-client/src/generated/contract.ts";

/** The voice of the player of the stories. */
export const NARRATOR = "aula/george";
/** The second of each paragraph with that voice, and its text, in the chapters of the video. */
const SPOKEN: readonly (readonly [
  chapter: string,
  title: string,
  paragraphs: readonly (readonly [seconds: number, text: string])[],
])[] = [
  [
    "a-bank-in-two-columns",
    "A bank in two columns",
    [
      [
        6.6,
        "Picture a bank as two columns. The left column holds what the bank owns, mostly loans, with a slice of cash on top. The right column holds what the bank owes, the deposits that it must repay to its customers.",
      ],
      [
        22.9,
        "The gap at the top of the right-hand column is equity. It equals what the bank owns minus what it owes. It is the cushion that absorbs losses.",
      ],
      [
        34.5,
        "When a customer deposits fifteen dollars in cash at the bank, cash grows by fifteen, and so does what the bank owes. Both columns rise together. The cushion stays exactly the same.",
      ],
      [
        49.1,
        "A bank can face three kinds of trouble, and the first is funding pressure. The money flowing in becomes harder or more expensive to raise and to keep.",
      ],
      [
        60.4,
        "The second is illiquidity. Payments fall due, and the cash slice runs out, even though the loans still outweigh everything the bank owes.",
      ],
      [
        71.4,
        "The third is insolvency. Losses eat into the loans until the left column is shorter than what the bank owes. New deposits can keep payments flowing for a while. They pass through the cash slice and straight out. The hole stays the same size.",
      ],
    ],
  ],
  [
    "how-a-run-feeds-itself",
    "How a run feeds itself",
    [
      [
        93.9,
        "In mid-March twenty twenty-three, the host turned to Credit Suisse. He pointed out that a bank serving wealthy clients does not need a mass panic. A dozen worried clients can pull their own money, their companies' money, and tell their friends to follow.",
      ],
      [
        111.5,
        "Every withdrawal takes cash out of the left column, and the deposits shrink by an equal amount. Watch the cushion. It rides down, but it keeps its thickness. What runs out first is cash.",
      ],
      [
        127.1,
        "Short of cash, a bank may have to sell loans quickly, below their value. That difference is a real loss, and it comes straight out of the cushion. A thinner cushion frightens more depositors, so the loop turns faster.",
      ],
      [
        143.7,
        "The host's second point was isolation. He reported that rivals were limiting their dealings with Credit Suisse, among them Deutsche Bank and Société Générale. Funding that lenders do not renew drains cash from any bank, just like a departing customer.",
      ],
      [
        162.2,
        "Emergency money can refill a bank's cash slice and stop the forced sales. But it cannot repair the loss already taken, or make customers and lenders stay.",
      ],
      [
        174.3,
        "For Credit Suisse, the host doubted that about fifty-four billion dollars of emergency liquidity could overcome the collapse in confidence.",
      ],
      [
        184,
        "A strong capital figure does not settle this. In July twenty twenty-two, Credit Suisse reported a core capital ratio of thirteen and a half percent. A ratio measures the cushion. It does not show today's cash, or whether lenders will keep lending.",
      ],
    ],
  ],
  [
    "insured-up-to-a-line",
    "Insured up to a line",
    [
      [
        206.3,
        "In March twenty twenty-three, the FDIC's standard insurance covered American deposits up to two hundred and fifty thousand dollars. The limit applied per depositor, per insured bank, per ownership category. Above that line, money was uninsured.",
      ],
      [225.2, "Uninsured balances give large depositors a reason to leave first and wait for answers later."],
      [
        232.6,
        "The host uses a bank. That bank raised its advertised coverage from two hundred and fifty thousand to five million dollars per account. It did this by spreading deposits across a network of banks.",
      ],
      [
        247.3,
        "These deposit networks split one large balance into pieces at many banks, each under that bank's own limit. The money spreads out, and no bank's limit rises.",
      ],
      [
        259.7,
        "Silicon Valley Bank showed what that line meant in a real bank run. Its uninsured depositors ran, and its cash drained. Regulators closed it on the tenth of March. A Federal Reserve review later named interest-rate and liquidity risks, and failures by management and supervisors.",
      ],
      [
        281.6,
        "On the twelfth of March, the authorities announced that they would protect all of its depositors, above the line as well. The protection excluded its shareholders.",
      ],
      [
        293.6,
        "That rescue covered one failed bank. It did not create an ordinary right to unlimited insurance anywhere else.",
      ],
    ],
  ],
  [
    "who-absorbs-the-loss",
    "Who absorbs the loss",
    [
      [
        305.7,
        "The host set out his simplified order of claims in a bank. Depositors come first, then other debt, then bondholders, and shareholders last, with whatever is left. Protecting depositors is not the same as protecting investors.",
      ],
      [
        323.6,
        "His example was General Motors after two thousand eight. The business survived a restructuring. That restructuring cancelled the old shares, and their holders received nothing.",
      ],
      [
        337.2,
        "Before the decisive weekend, the host argued for breaking Credit Suisse up. His plan gave its strategic Swiss businesses to UBS, and other viable parts to outside buyers. He warned that a wholesale takeover would leave Switzerland with an even larger concentration of banking risk.",
      ],
      [
        357.8,
        "The Swiss supervisor is FINMA. On the nineteenth of March, it approved a takeover of the whole bank by UBS. The approval came with extraordinary public support and arrangements to keep banking services running without interruption.",
      ],
      [
        374.8,
        "Credit Suisse had bonds called Additional Tier One, or AT1, ranked below Tier 2. FINMA wrote about sixteen billion francs of them down to zero. It invoked emergency legislation and a viability-event clause in their contracts.",
      ],
      [
        392.7,
        "The write-down spared the Tier Two bonds. The order of claims did not decide this on its own. The AT1 bonds carried a loss trigger in their own contract.",
      ],
    ],
  ],
  [
    "the-contract-and-the-court",
    "The contract and the court",
    [
      [
        408.3,
        "The host's lesson was to read the prospectus before buying. In his account, holders had accepted a contingency clause that could send the bonds to zero, and had agreed not to sue. He contrasted them with Argentine bondholders who held out and sued.",
      ],
      [
        426.3,
        "The clause was real, and FINMA invoked it. But the host's claim about the court was too categorical. In May twenty twenty-three, a court recorded about two hundred and thirty appeals from investors.",
      ],
      [
        441.5,
        "Those appeals showed only that the door was open. They did not show that the investors would win, or that the write-down was unlawful. Accepting a loss clause does not remove every way to contest how it was applied.",
      ],
      [
        457.1,
        "Cash, solvency and protection are separate questions. Lost confidence can drain the cash while the cushion still looks thick. A rescue of the bank can still leave its investors with nothing.",
      ],
    ],
  ],
];

export const PARAGRAPHS: readonly VideoParagraph[] = SPOKEN.flatMap(([chapter, title, paragraphs], at) =>
  paragraphs.map(([seconds, text], index) => ({
    chapter,
    chapterNumber: at + 1,
    title,
    number: index + 1,
    starts: { [NARRATOR]: seconds },
    text,
  })),
);
