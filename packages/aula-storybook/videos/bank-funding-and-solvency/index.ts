import { AulaThumbnail, type AulaVideo, m } from "@beff/aula";
import { kit } from "example-kit";

import bankFunding from "fixture-videos/bank-funding-and-solvency";
import { box, label, path, person } from "../shared/story-video.ts";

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

// The video that the stories play.
const video: AulaVideo = { ...bankFunding, thumbnail: () => Promise.resolve({ default: AulaThumbnail(twoColumns) }) };
export default video;
