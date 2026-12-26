import { expect, test } from "vitest";

import { getStillsMemoized } from "../src/stills.ts";
import { dataDocument, fakePageBag, unused } from "./fixtures/page-bag.ts";

/** The size of the box of a thumbnail. */
const SIZE = { width: 320, height: 180 };

/** A bitmap of the width `width`, which records its close in `closed`. */
const bitmap = (width: number, closed: number[]): ImageBitmap => ({
  width,
  height: 1,
  close: () => {
    closed.push(width);
  },
});

/** The stills over videos that give thumbnails. The browser tests have the stills of the articles (view-moves.spec.ts). */
function stillsOf() {
  /** The thumbnails that the videos were asked for, each answered at its `answer`: its width is its place in this list. */
  const drawn: { name: string; answer: () => void }[] = [];
  const closed: number[] = [];
  const capabilities = fakePageBag({
    document: dataDocument("en"),
    videos: {
      still: unused,
      thumbnail: (name) => {
        const { promise, resolve } = Promise.withResolvers<ImageBitmap>();
        const at = drawn.length;
        drawn.push({
          name,
          answer: () => {
            resolve(bitmap(at, closed));
          },
        });
        return promise;
      },
      slides: unused,
    },
    render: { slide: unused },
    blobUrl: unused,
  });
  return { stills: getStillsMemoized(capabilities), drawn, closed };
}

test("8 thumbnails are made at a time in the order of the asks; a box that leaves before its turn leaves the queue", async () => {
  const { stills, drawn, closed } = stillsOf();
  const [first, second] = ["a", "b", "c", "d", "e", "f", "g", "h"].map((name) => stills.thumbnail(name, SIZE));
  const gone = stills.thumbnail("gone", SIZE);
  void stills.thumbnail("last", SIZE);
  // Eight in flight; "gone" and "last" wait.
  expect(drawn.map((one) => one.name)).toEqual(["a", "b", "c", "d", "e", "f", "g", "h"]);
  gone.leave();
  drawn[0]?.answer();
  expect((await first?.image)?.width).toBe(0);
  await Promise.resolve();
  // "gone" left: the next is "last".
  expect(drawn.map((one) => one.name)).toEqual(["a", "b", "c", "d", "e", "f", "g", "h", "last"]);
  drawn[1]?.answer();
  expect((await second?.image)?.width).toBe(1);
  expect(closed).toEqual([]);
});

test("a box that leaves the view closes its bitmap; when it comes back, it gets a new one", async () => {
  const { stills, drawn, closed } = stillsOf();
  const first = stills.thumbnail("a", SIZE);
  drawn[0]?.answer();
  expect((await first.image).width).toBe(0);
  expect(closed).toEqual([]);
  first.leave();
  await first.image;
  await Promise.resolve();
  expect(closed).toEqual([0]);
  const again = stills.thumbnail("a", SIZE);
  // A box that leaves before its picture comes closes it when it comes.
  again.leave();
  drawn[1]?.answer();
  await again.image;
  await Promise.resolve();
  expect(closed).toEqual([0, 1]);
});
