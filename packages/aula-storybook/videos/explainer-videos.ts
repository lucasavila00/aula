import { AulaPlaylist, AulaThumbnail, m, say } from "@beff/aula";
import { kit } from "example-kit";

import bankFunding from "fixture-videos/bank-funding-and-solvency";
import { box, label, path, storyVideo } from "./story-video.ts";

const person = (at: m.Point, color: m.Color, scale: number) => kit.figure({ color, scale, fill: 1 }).moveTo(at);

/** The two columns of a bank, and its depositors. */
const twoColumns = () =>
  m.VGroup(
    box(2.6, 1.6, [-3.6, 2], kit.CASH, 0.35),
    label("cash", [-3.6, 2], kit.INK, 48),
    box(2.6, 4, [-3.6, -0.9], kit.ASSET, 0.35),
    label("loans", [-3.6, -0.9], kit.INK, 48),
    box(2.6, 1.2, [-0.6, 2.2], kit.EQUITY, 0.35),
    label("equity", [-0.6, 2.2], kit.INK, 48),
    box(2.6, 4.4, [-0.6, -0.7], kit.LIAB, 0.35),
    label("deposits", [-0.6, -0.7], kit.INK, 42),
    ...[1.4, -0.7, -2.8].flatMap((y) => [
      path(
        [
          [0.8, -0.7],
          [3.4, y],
        ],
        kit.LIAB,
        5,
      ),
      person([4.2, y], kit.LIAB, 2.6),
    ]),
  );

/** A jar that holds a small part of what people paid in. */
const reserve = () =>
  m.VGroup(
    box(3.8, 1.3, [0, -2.05], kit.CASH, 0.8),
    label("10%", [0, -2.05], kit.BG, 60),
    path(
      [
        [-2, 2.8],
        [-2, -2.8],
        [2, -2.8],
        [2, 2.8],
      ],
      kit.INK,
      10,
    ),
    m.DashedLine([-2, 1.9], [2, 1.9]).setStroke(kit.DIM, { width: 5 }),
    ...[-5, 5].map((x) => person([x, -1.2], kit.LIAB, 5)),
  );

/** Bars that grow faster each year, and the curve over them. */
const compound = () => {
  const tops = Array.from({ length: 8 }, (_, year) => 0.8 * 1.3 ** year);
  return m.VGroup(
    ...tops.map((top, year) => box(1, top, [year * 1.3 - 4.55, top / 2 - 2.8], kit.ASSET, 0.5)),
    m
      .FunctionGraph((x) => 0.8 * 1.3 ** ((x + 4.55) / 1.3) - 2.4, { xRange: [-5.2, 4.7] })
      .setStroke(kit.EQUITY, { width: 10 }),
  );
};

/** A card, two banks and a shop, with the message between them. */
const payment = () =>
  m.VGroup(
    box(3, 1.9, [-5, 0], kit.EQUITY, 0.85),
    path(
      [
        [-6.4, 0.45],
        [-3.6, 0.45],
      ],
      kit.BG,
      22,
    ),
    ...[1.8, -1.8].flatMap((y) => [
      m.Arrow([-3.3, y / 4], [-1.3, y], { color: kit.DIM, strokeWidth: 7 }),
      box(2.4, 1.5, [0, y], kit.VIOLET, 0.35),
      label("bank", [0, y], kit.INK, 48),
      m.Arrow([1.3, y], [3.3, y / 4], { color: kit.DIM, strokeWidth: 7 }),
    ]),
    m
      .Circle({ radius: 1.4, color: kit.CASH })
      .setStroke({ width: 8 })
      .setFill(kit.CASH, { opacity: 0.2 })
      .moveTo([5, 0]),
    path(
      [
        [4.4, 0],
        [4.85, -0.5],
        [5.65, 0.55],
      ],
      kit.CASH,
      14,
    ),
  );

/** Equal payments: the interest gets smaller and the loan part larger. */
const mortgage = () =>
  m.VGroup(
    ...Array.from({ length: 10 }, (_, year) => {
      const interest = 3.6 - year * 0.36;
      const x = year * 1.15 - 5.2;
      return m.VGroup(
        box(0.85, 4.8 - interest, [x, -2.6 + (4.8 - interest) / 2], kit.LIAB, 0.7),
        box(0.85, interest, [x, 2.2 - interest / 2], kit.LOSS, 0.7),
      );
    }),
    path(
      [
        [-6, -2.8],
        [6, -2.8],
      ],
      kit.DIM,
      6,
    ),
  );

/** One bank in the middle of the others. */
const centralBank = () => {
  const around = Array.from({ length: 6 }, (_, at): m.Point => {
    const angle = (at * Math.PI) / 3;
    return [4.6 * Math.cos(angle), 2.7 * Math.sin(angle)];
  });
  return m.VGroup(
    ...around.map((at) => path([[0, 0], at], kit.DIM, 6)),
    ...around.map((at) =>
      m.Circle({ radius: 0.65, color: kit.LIAB }).setStroke({ width: 6 }).setFill("#243A5C", { opacity: 1 }).moveTo(at),
    ),
    m.Circle({ radius: 1.4, color: kit.VIOLET }).setStroke({ width: 8 }).setFill("#4A3F66", { opacity: 1 }),
    label("2%", [0, 0], kit.INK, 72),
  );
};

const equityFormula = () =>
  m.MathTex("\\text{equity}", "=", "\\text{assets}", "-", "\\text{debts}", {
    fontSize: 96,
    texToColorMap: { "\\text{equity}": kit.EQUITY, "\\text{assets}": kit.ASSET, "\\text{debts}": kit.LIAB },
  });

/** The profit goes up while the cash goes down. */
const cashFlow = () =>
  m.VGroup(
    path(
      [
        [-5.6, 2.9],
        [-5.6, -2.8],
        [5.6, -2.8],
      ],
      kit.DIM,
      6,
    ),
    path(
      [
        [-5.2, -1.4],
        [-2.8, -0.6],
        [-0.4, 0],
        [2, 1.3],
        [4, 2.2],
      ],
      kit.EQUITY,
      12,
    ),
    label("profit", [5.4, 2.4], kit.EQUITY, 48),
    path(
      [
        [-5.2, 1.6],
        [-2.8, 1.9],
        [-0.4, 0.4],
        [2, -1],
        [4, -1.9],
      ],
      kit.CASH,
      12,
    ),
    label("cash", [5.3, -1.8], kit.CASH, 48),
  );

/** Three pages, one for each statement. */
const statements = () =>
  m.VGroup(
    ...[kit.ASSET, kit.EQUITY, kit.CASH].map((color, at) => {
      const x = (at - 1) * 4.2;
      return m.VGroup(
        box(3.2, 4.8, [x, 0], color, 0.18),
        ...[1.6, 0.9, 0.2].map((y) =>
          path(
            [
              [x - 1.1, y],
              [x + 1.1, y],
            ],
            color,
            6,
          ),
        ),
        ...[0.7, 1.3, 1].map((height, bar) => box(0.55, height, [x - 0.8 + bar * 0.8, -1.8 + height / 2], color, 0.8)),
      );
    }),
  );

/** A seesaw: the rate is high, and the price is low. */
const seesaw = () =>
  m.VGroup(
    m
      .Polygon([-1, -2.6], [1, -2.6], [0, -0.4], { color: kit.DIM })
      .setStroke({ width: 6 })
      .setFill(kit.DIM, { opacity: 0.4 }),
    path(
      [
        [-5, -1.6],
        [5, 0.9],
      ],
      kit.INK,
      14,
    ),
    box(2.6, 1.5, [-4, -0.15], kit.LIAB, 0.6),
    label("price", [-4, -0.15], kit.INK, 48),
    box(2.6, 1.5, [4, 1.8], kit.LOSS, 0.6),
    label("rates", [4, 1.8], kit.INK, 48),
  );

/** The three playlists of the project "Explainer videos" (data.ts). */
export const explainerVideos = [
  AulaPlaylist({
    id: "how-banks-work",
    title: "How banks work",
    videos: [
      // The video that the stories play.
      { ...bankFunding, thumbnail: () => Promise.resolve({ default: AulaThumbnail(twoColumns) }) },
      storyVideo({
        id: "bank-reserves",
        linkId: "zEest1rCaI-nl5BTP3g28g",
        title: say`Why Banks Keep a Reserve`,
        chapters: 3,
        picture: reserve,
      }),
      storyVideo({
        id: "compound-interest",
        linkId: "XY4-lRlapu9_pXIX4uaxYg",
        title: say`How Interest Compounds`,
        chapters: 2,
        picture: compound,
      }),
      storyVideo({
        id: "card-payment",
        linkId: "bNZQMRQLhdKMIFfRIhS4EQ",
        title: say`What Happens Between the Moment You Tap Your Card and the Moment the Shop Gets Its Money`,
        chapters: 4,
        picture: payment,
      }),
      storyVideo({
        id: "mortgage",
        linkId: "5xIGGmTVqWZNP7y-GAfNOg",
        title: say`How a Mortgage Is Paid Off`,
        chapters: 3,
        picture: mortgage,
      }),
      storyVideo({
        id: "central-bank",
        linkId: "OlNyhAteGWQetEZeYSxYmw",
        title: say`What a Central Bank Does`,
        chapters: 4,
        picture: centralBank,
      }),
    ],
  }),
  AulaPlaylist({
    id: "reading-the-numbers",
    title: "Reading the numbers",
    theme: { picture: { background: "#14283F" } },
    videos: [
      storyVideo({
        id: "equity-in-one-line",
        linkId: "cTaZwTuD8rmzpnDHvEfc8A",
        title: say`Equity in One Line`,
        chapters: 1,
        picture: equityFormula,
      }),
      storyVideo({
        id: "cash-is-not-profit",
        linkId: "XHM0L5tG8ibWnp5mhjogzQ",
        title: say`Cash Is Not Profit`,
        chapters: 3,
        picture: cashFlow,
      }),
      storyVideo({
        id: "three-statements",
        linkId: "2aq_zGCEZcUVPzuKVr7Ntw",
        title: say`The Three Statements`,
        chapters: 3,
        picture: statements,
      }),
    ],
  }),
  AulaPlaylist({
    id: "markets",
    title: "Markets",
    videos: [
      storyVideo({
        id: "bond-prices",
        linkId: "De9aPVVBVFPKNBtzbn8Mww",
        title: say`Why Bond Prices Fall When Rates Rise`,
        chapters: 2,
        picture: seesaw,
      }),
    ],
  }),
];
