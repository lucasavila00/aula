import type { SceneFile } from "aula-engine";
import { expect, test } from "vitest";

import { getStillsMemoized } from "../src/stills.ts";
import { dataDocument, fakePageBag, paragraphTimes, unused } from "./fixtures/page-bag.ts";

/** A bitmap of a thumbnail, as wide as its scene's first byte and as high as its count of bytes,
 * that records its close in `closed`. */
const bitmap = (scene: Uint8Array, closed: number[]): ImageBitmap => {
  const width = scene[0] ?? 0;
  return {
    width,
    height: scene.length,
    close: () => {
      closed.push(width);
    },
  };
};

// The stills of the article (#1265): each chapter is drawn and painted one time, and kept for the life of the page.

/** The stills over videos whose chapter 1 has no paragraph, with what each part was asked. */
function stillsOf() {
  const asked: string[] = [];
  /** The thumbnails that the videos were asked for, each answered at its `answer`: its scene's first
   * byte is its place in this list. */
  const drawn: { name: string; answer: () => void }[] = [];
  const painted: number[][] = [];
  const closed: number[] = [];
  let made = 0;
  const capabilities = fakePageBag({
    document: dataDocument("en"),
    videos: {
      stills: (name, chapter) => {
        asked.push(`${name}/${String(chapter)}`);
        if (chapter === 1) return Promise.resolve(null);
        return Promise.resolve({
          scene: { bytes: new Uint8Array(4), pictures: [] },
          paragraphs: [paragraphTimes({ still: 10, alt: "a dot" }), paragraphTimes({ still: 20 })],
        });
      },
      thumbnail: (name) => {
        const { promise, resolve } = Promise.withResolvers<SceneFile>();
        const at = drawn.length;
        drawn.push({
          name,
          answer: () => {
            resolve({ bytes: new Uint8Array([at, 0, 0, 0]), pictures: [] });
          },
        });
        return promise;
      },
      slides: unused,
    },
    render: {
      stills: (_scene, frames) => {
        painted.push(frames);
        return Promise.resolve(frames.map((frame) => new Blob([String(frame)])));
      },
      thumbnail: (scene) => {
        const picture = bitmap(scene.bytes, closed);
        // The render task takes the bytes: they move to its worker.
        structuredClone(scene.bytes.buffer, { transfer: [scene.bytes.buffer] });
        return Promise.resolve(picture);
      },
      slide: unused,
    },
    blobUrl: () => Promise.resolve(`blob:${String((made += 1))}`),
  });
  return { stills: getStillsMemoized(capabilities), asked, painted, drawn, closed };
}

test("a still is its chapter's picture with its alt text; the same request is the same promise, and each chapter is asked for and painted one time", async () => {
  const { stills, asked, painted } = stillsOf();
  const first = stills.still("intro", 0, 0);
  expect(stills.still("intro", 0, 0)).toBe(first);
  const second = stills.still("intro", 0, 1);
  expect(await first).toEqual({ src: "blob:1", alt: "a dot" });
  expect(await second).toEqual({ src: "blob:2", alt: "" });
  expect(asked).toEqual(["intro/0"]);
  expect(painted).toEqual([[10, 20]]);
  // A chapter with no paragraph has no still.
  expect(await stills.still("intro", 1, 0)).toBeUndefined();
});

test("thumbnails load 8 at a time in the order of the asks; a box that leaves before its turn leaves the queue", async () => {
  const { stills, painted, drawn, closed } = stillsOf();
  const first = stills.thumbnail("a");
  const second = stills.thumbnail("b");
  // A second box of the same video waits for the same scene.
  const twin = stills.thumbnail("a");
  const more = ["c", "d", "e", "f", "g", "h"].map((name) => stills.thumbnail(name));
  const gone = stills.thumbnail("gone");
  void stills.thumbnail("last");
  // Eight in flight; "gone" and "last" wait.
  expect(drawn.map((one) => one.name)).toEqual(["a", "b", "c", "d", "e", "f", "g", "h"]);
  gone.leave();
  drawn[0]?.answer();
  expect((await first.image).width).toBe(0);
  expect((await twin.image).width).toBe(0);
  // A thumbnail is a bitmap of the render task, with no PNG of `paint`.
  expect(painted).toEqual([]);
  // "gone" left: the next is "last".
  expect(drawn.map((one) => one.name)).toEqual(["a", "b", "c", "d", "e", "f", "g", "h", "last"]);
  drawn[1]?.answer();
  expect((await second.image).width).toBe(1);
  drawn[2]?.answer();
  expect((await more[0]?.image)?.width).toBe(2);
  expect(closed).toEqual([]);
});

test("a box that leaves the view closes its bitmap; when it comes back, the kept scene is painted again", async () => {
  const { stills, drawn, closed } = stillsOf();
  const first = stills.thumbnail("a");
  drawn[0]?.answer();
  const shown = await first.image;
  expect(shown.width).toBe(0);
  expect(closed).toEqual([]);
  first.leave();
  await first.image;
  await Promise.resolve();
  expect(closed).toEqual([0]);
  // Back in the view: a new bitmap of the same scene, with no new load.
  const again = stills.thumbnail("a");
  const back = await again.image;
  expect(back).not.toBe(shown);
  // The kept scene was not given away by the first paint.
  expect(back.height).toBe(4);
  expect(drawn.map((one) => one.name)).toEqual(["a"]);
  // A box that leaves before its picture comes closes it when it comes.
  const early = stills.thumbnail("b");
  early.leave();
  drawn[1]?.answer();
  await early.image;
  await Promise.resolve();
  expect(closed).toEqual([0, 1]);
});

test("the load of the next thumbnail starts when the scene of one in flight comes back, not after its paint", async () => {
  const loaded: string[] = [];
  const paints: (() => void)[] = [];
  /** Settles when the paint of the first thumbnail starts. */
  const painting = Promise.withResolvers<void>();
  const stills = getStillsMemoized(
    fakePageBag({
      document: dataDocument("en"),
      videos: {
        stills: () => Promise.resolve(null),
        thumbnail: (name) => {
          loaded.push(name);
          return Promise.resolve({ bytes: new Uint8Array([loaded.length]), pictures: [] });
        },
        slides: unused,
      },
      render: {
        stills: () => Promise.resolve([]),
        thumbnail: (scene) => {
          const { promise, resolve } = Promise.withResolvers<ImageBitmap>();
          paints.push(() => {
            resolve(bitmap(scene.bytes, []));
          });
          painting.resolve();
          return promise;
        },
        slide: unused,
      },
    }),
  );
  const names = ["a", "b", "c", "d", "e", "f", "g", "h", "i"];
  const asks = names.map((name) => stills.thumbnail(name));
  expect(loaded).toEqual(names.slice(0, 8));
  await painting.promise;
  // The paint of "a" has not ended, and the ninth loads.
  expect(loaded).toEqual(names);
  for (const paint of paints) paint();
  expect((await asks[0]?.image)?.width).toBe(1);
});
