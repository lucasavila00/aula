import { expect, test } from "vitest";

import { getStillsMemoized } from "../src/stills.ts";
import { dataDocument, fakePageBag, unused } from "./fixtures/page-bag.ts";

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

// The stills of the article (#1265): each chapter is drawn and painted one time, and a change of
// the files drops the kept pictures.

/** The stills over a build whose chapter 1 is not drawn, with what each part was asked. */
function stillsOf() {
  const asked: string[] = [];
  /** The thumbnails that the build was asked for, each answered at its `answer`: its scene's first
   * byte is its place in this list. */
  const drawn: { name: string; answer: () => void }[] = [];
  const painted: number[][] = [];
  const dropped: string[] = [];
  const closed: number[] = [];
  let made = 0;
  const capabilities = fakePageBag({
    document: dataDocument("en"),
    build: {
      stills: (name, chapter) => {
        asked.push(`${name}/${String(chapter)}`);
        if (chapter === 1) return Promise.resolve(null);
        return Promise.resolve({ scene: new Uint8Array(new ArrayBuffer(4)), frames: [10, 20], alts: ["a dot", ""] });
      },
      thumbnail: (name) => {
        const { promise, resolve } = Promise.withResolvers<{
          scene: Uint8Array<ArrayBuffer> | null | undefined;
          problem: string | null | undefined;
        }>();
        const at = drawn.length;
        drawn.push({
          name,
          answer: () => {
            resolve(
              name === "broken"
                ? { scene: null, problem: "no mobject" }
                : { scene: new Uint8Array([at, 0, 0, 0]), problem: null },
            );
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
        const picture = bitmap(scene, closed);
        // The render task takes the bytes: they move to its worker.
        structuredClone(scene.buffer, { transfer: [scene.buffer] });
        return Promise.resolve(picture);
      },
      slide: unused,
    },
    blobUrl: () => Promise.resolve(`blob:${String((made += 1))}`),
    dropUrl: (url) => {
      dropped.push(url);
    },
  });
  return { stills: getStillsMemoized(capabilities), asked, painted, dropped, drawn, closed };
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
  // A chapter that the build does not draw has no still.
  expect(await stills.still("intro", 1, 0)).toBeUndefined();
});

test("a change of the files drops the URLs of the kept stills and adds one to the revision: the next request asks the build again", async () => {
  const { stills, asked, dropped } = stillsOf();
  await stills.still("intro", 0, 0);
  stills.forget();
  expect(stills.revision.get()).toBe(1);
  await stills.still("intro", 0, 0);
  expect(dropped).toEqual(["blob:1", "blob:2"]);
  expect(asked).toEqual(["intro/0", "intro/0"]);
});

test("thumbnails go to the build 8 at a time in the order of the asks; a box that leaves before its turn leaves the queue; an error is its message", async () => {
  const { stills, painted, drawn, closed } = stillsOf();
  const first = stills.thumbnail("a", 0);
  const broken = stills.thumbnail("broken", 0);
  // A second box of the same video waits for the same build.
  const twin = stills.thumbnail("a", 0);
  const more = ["c", "d", "e", "f", "g", "h"].map((name) => stills.thumbnail(name, 0));
  const gone = stills.thumbnail("gone", 0);
  void stills.thumbnail("last", 0);
  // Eight in flight; "gone" and "last" wait.
  expect(drawn.map((one) => one.name)).toEqual(["a", "broken", "c", "d", "e", "f", "g", "h"]);
  gone.leave();
  drawn[0]?.answer();
  expect((await first.image).picture?.width).toBe(0);
  expect((await twin.image).picture?.width).toBe(0);
  // A thumbnail is a bitmap of the render task, with no PNG of `paint`.
  expect(painted).toEqual([]);
  // "gone" left: the next is "last".
  expect(drawn.map((one) => one.name)).toEqual(["a", "broken", "c", "d", "e", "f", "g", "h", "last"]);
  drawn[1]?.answer();
  expect(await broken.image).toEqual({ problem: "no mobject" });
  drawn[2]?.answer();
  expect((await more[0]?.image)?.picture?.width).toBe(2);
  // The files change: the same video is drawn again.
  stills.forget();
  void stills.thumbnail("a", 1);
  expect(drawn.at(-1)?.name).toBe("a");
  expect(closed).toEqual([]);
});

test("a box that leaves the view closes its bitmap; when it comes back, the kept scene is painted again", async () => {
  const { stills, drawn, closed } = stillsOf();
  const first = stills.thumbnail("a", 0);
  drawn[0]?.answer();
  const shown = await first.image;
  expect(shown.picture?.width).toBe(0);
  expect(closed).toEqual([]);
  first.leave();
  await first.image;
  await Promise.resolve();
  expect(closed).toEqual([0]);
  // Back in the view: a new bitmap of the same scene, with no new build.
  const again = stills.thumbnail("a", 0);
  const back = await again.image;
  expect(back.picture).not.toBe(shown.picture);
  // The kept scene was not given away by the first paint.
  expect(back.picture?.height).toBe(4);
  expect(drawn.map((one) => one.name)).toEqual(["a"]);
  // A box that leaves before its picture comes closes it when it comes.
  const early = stills.thumbnail("b", 0);
  early.leave();
  drawn[1]?.answer();
  await early.image;
  await Promise.resolve();
  expect(closed).toEqual([0, 1]);
});

test("the build of the next thumbnail starts when the scene of one in flight comes back, not after its paint", async () => {
  const built: string[] = [];
  const paints: (() => void)[] = [];
  /** Settles when the paint of the first thumbnail starts. */
  const painting = Promise.withResolvers<void>();
  const stills = getStillsMemoized(
    fakePageBag({
      document: dataDocument("en"),
      build: {
        stills: () => Promise.resolve(null),
        thumbnail: (name) => {
          built.push(name);
          return Promise.resolve({ scene: new Uint8Array([built.length]), problem: null });
        },
        slides: unused,
      },
      render: {
        stills: () => Promise.resolve([]),
        thumbnail: (scene) => {
          const { promise, resolve } = Promise.withResolvers<ImageBitmap>();
          paints.push(() => {
            resolve(bitmap(scene, []));
          });
          painting.resolve();
          return promise;
        },
        slide: unused,
      },
    }),
  );
  const names = ["a", "b", "c", "d", "e", "f", "g", "h", "i"];
  const asks = names.map((name) => stills.thumbnail(name, 0));
  expect(built).toEqual(names.slice(0, 8));
  await painting.promise;
  // The paint of "a" has not ended, and the build has the ninth.
  expect(built).toEqual(names);
  for (const paint of paints) paint();
  expect((await asks[0]?.image)?.picture?.width).toBe(1);
});
