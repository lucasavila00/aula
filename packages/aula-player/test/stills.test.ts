import { expect, test } from "vitest";

import { articleStills } from "../src/stills.ts";

// The stills of the article (#1265): each chapter is drawn and painted one time, and a change of
// the files drops the kept pictures.

/** The stills over a build whose chapter 1 is not drawn, with what each part was asked. */
function stillsOf() {
  const asked: string[] = [];
  /** The thumbnails that the build was asked for, each answered at its `answer`. */
  const drawn: { name: string; answer: () => void }[] = [];
  const painted: number[][] = [];
  const dropped: string[] = [];
  let made = 0;
  const stills = articleStills({
    ask: (name, chapter) => {
      asked.push(`${name}/${String(chapter)}`);
      if (chapter === 1) return Promise.resolve(null);
      return Promise.resolve({ scene: new Uint8Array(new ArrayBuffer(4)), frames: [10, 20], alts: ["a dot", ""] });
    },
    thumbnail: (name) => {
      const { promise, resolve } = Promise.withResolvers<{
        scene: Uint8Array<ArrayBuffer> | null | undefined;
        problem: string | null | undefined;
      }>();
      drawn.push({
        name,
        answer: () => {
          resolve(
            name === "broken"
              ? { scene: null, problem: "no mobject" }
              : { scene: new Uint8Array(new ArrayBuffer(4)), problem: null },
          );
        },
      });
      return promise;
    },
    paint: (_scene, frames) => {
      painted.push(frames);
      return Promise.resolve(frames.map((frame) => new Blob([String(frame)])));
    },
    url: () => Promise.resolve(`blob:${String((made += 1))}`),
    drop: (url) => {
      dropped.push(url);
    },
  });
  return { stills, asked, painted, dropped, drawn };
}

test("a still is its chapter's picture with its alt text; the same request is the same promise, and each chapter is asked for and painted one time", async () => {
  const { stills, asked, painted } = stillsOf();
  const first = stills.still("intro", 0, 0, 0);
  expect(stills.still("intro", 0, 0, 0)).toBe(first);
  const second = stills.still("intro", 0, 1, 0);
  expect(await first).toEqual({ src: "blob:1", alt: "a dot" });
  expect(await second).toEqual({ src: "blob:2", alt: "" });
  expect(asked).toEqual(["intro/0"]);
  expect(painted).toEqual([[10, 20]]);
  // A chapter that the build does not draw has no still.
  expect(await stills.still("intro", 1, 0, 0)).toBeUndefined();
});

test("a change of the files drops the URLs of the kept stills and adds one to the revision: the next request asks the build again", async () => {
  const { stills, asked, dropped } = stillsOf();
  await stills.still("intro", 0, 0, 0);
  stills.forget();
  expect(stills.revision.get()).toBe(1);
  await stills.still("intro", 0, 0, 1);
  expect(dropped).toEqual(["blob:1", "blob:2"]);
  expect(asked).toEqual(["intro/0", "intro/0"]);
});

test("thumbnails are drawn one at a time in the order of the asks; a box that leaves before its turn leaves the queue; an error is its message", async () => {
  const { stills, painted, drawn, dropped } = stillsOf();
  const first = stills.thumbnail("a", 0);
  const gone = stills.thumbnail("b", 0);
  const broken = stills.thumbnail("broken", 0);
  expect(stills.thumbnail("a", 0).image).toBe(first.image);
  // One request in flight.
  expect(drawn.map((one) => one.name)).toEqual(["a"]);
  gone.leave();
  drawn[0]?.answer();
  expect(await first.image).toEqual({ src: "blob:1" });
  expect(painted).toEqual([[0]]);
  await Promise.resolve();
  // "b" left: the next is "broken".
  expect(drawn.map((one) => one.name)).toEqual(["a", "broken"]);
  drawn[1]?.answer();
  expect(await broken.image).toEqual({ problem: "no mobject" });
  // The files change: the pictures go, and the same video is drawn again.
  stills.forget();
  await Promise.resolve();
  expect(dropped).toEqual(["blob:1"]);
  void stills.thumbnail("a", 1);
  expect(drawn.map((one) => one.name)).toEqual(["a", "broken", "a"]);
});
