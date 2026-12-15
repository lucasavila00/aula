import { expect, test } from "vitest";

import { articleStills } from "../src/stills.ts";

// The stills of the article (#1265): each chapter is drawn and painted one time, and a change of
// the files drops the kept pictures.

/** The stills over a build whose chapter 1 is not drawn, with what each part was asked. */
function stillsOf() {
  const asked: string[] = [];
  const painted: number[][] = [];
  const dropped: string[] = [];
  let made = 0;
  const stills = articleStills({
    ask: (name, chapter) => {
      asked.push(`${name}/${String(chapter)}`);
      if (chapter === 1) return Promise.resolve(null);
      return Promise.resolve({ scene: new Uint8Array(new ArrayBuffer(4)), frames: [10, 20], alts: ["a dot", ""] });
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
  return { stills, asked, painted, dropped };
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
