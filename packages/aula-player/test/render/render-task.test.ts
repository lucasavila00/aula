// The render task (render-task.ts) in Node, with plain fake capabilities: when a chapter is prepared, and a slide whose
// picture does not decode fails with the decode message (#1326), not with the picture missing.

import { videoRun } from "@beff/aula/commands";
import { memoryStorage, type SceneFile } from "aula-engine";
import { SAMPLER } from "aula-engine/capability";
import { beforeAll, expect, test } from "vitest";
import { pageEngine } from "aula-engine/test";
import type { MakeBitmaps } from "../../src/render/bitmaps.ts";
import type { ToRender } from "../../src/render/protocol.ts";
import { photoScenes } from "../fixtures/photo.ts";
import { unused } from "../fixtures/page-bag.ts";
import { getScenesMemoized, slide, slideChapter, take } from "../../src/render/render-task.ts";

/** The root bag of a test. */
const tested = await pageEngine();

/** The lazies of the tests: they live as long as the test file. */
/** The number of compiles of the sampler module. */
let samplerMakes = 0;
/** The capabilities of a render task: the engine and the sampler module, made on their first use,
 * with the compiles of the sampler counted. */
const taskCapabilities = {
  ...tested,
  runStorage: memoryStorage(),
  clock: {
    now: () => 0,
    wall: () => 0,
    timeout: () => new AbortController().signal,
    pause: () => Promise.resolve(),
    after: () => ({ [Symbol.dispose]: () => undefined }),
  },
  screen: { frame: (then: () => void) => then() },
  bitmaps: { make: unused },
  assets: {
    ...tested.assets,
    wasm: (url: { readonly href: string }) => {
      if (url.href === SAMPLER.href) samplerMakes += 1;
      return tested.assets.wasm(url);
    },
  },
};

/** The scene with the photo's bytes after its PNG signature zeroed, so the sampler's PNG
 * decoder faults when a task makes its texture. */
let bad: SceneFile | undefined | null;
/** The scene with the photo, and a scene with no picture. */
let photo: SceneFile;
let plain: SceneFile;

beforeAll(async () => {
  await using _run = await videoRun(await pageEngine());
  ({ good: photo, bad, card: plain } = await photoScenes());
});

/** A fake offscreen canvas: a size, and a context of the two calls a frame with no chapter
 * makes. The tasks here fail at the texture, before any paint. */
function fakeCanvas(): OffscreenCanvas {
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => ({
      setTransform: () => undefined,
      clearRect: () => undefined,
    }),
  };
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- plain fake of the OffscreenCanvas subset the render task uses before a texture is made
  return canvas as unknown as OffscreenCanvas;
}

/** A canvas that draws nothing. */
function noPicture(): OffscreenCanvas {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- plain fake of the OffscreenCanvas subset that the task uses when it draws nothing
  return { width: 0, height: 0, getContext: () => null } as unknown as OffscreenCanvas;
}

/** A paint worker of its own with a canvas of `width` × `height` pixels and the scenes `scenes`, by their numbers. The test
 * is its bitmap worker. */
async function paintWorker(scenes: Readonly<Record<number, SceneFile>>, width: number, height: number) {
  /** The size of each job, in order. */
  const jobs: string[] = [];
  const answers: (() => void)[] = [];
  /** The sizes of the bitmaps that are closed. */
  const closed: string[] = [];
  const capabilities = {
    ...taskCapabilities,
    runStorage: memoryStorage(),
    assets: tested.assets,
    bitmaps: {
      make: (job: Parameters<MakeBitmaps>[0]) => {
        const size = `${String(job.width)}x${String(job.height)}`;
        jobs.push(size);
        return new Promise<ImageBitmap[]>((resolve) => {
          answers.push(() => resolve([{ width: job.width, height: job.height, close: () => closed.push(size) }]));
        });
      },
    },
  };
  for (const [id, scene] of Object.entries(scenes)) getScenesMemoized(capabilities).set(Number(id), scene);
  /** What came to the page, in order. */
  const told: string[] = [];
  /** Gives a message to the worker, and writes `name` when its answer comes. */
  const send = async (message: ToRender, name: string): Promise<void> => {
    const taken = await take(capabilities, message);
    void taken?.later.then((prepared) => told.push(prepared == null ? name : `${name} ${JSON.stringify(prepared)}`));
    await settled();
  };
  await send({ kind: "canvas", canvas: noPicture(), width, height, share: 1 }, "canvas");
  return {
    jobs,
    closed,
    told,
    send,
    add: (index: number, id: number) => send({ kind: "add", index, id, captions: NO_CAPTIONS }, "add"),
    /** The bitmap worker ends its job. */
    answer: async () => {
      answers.shift()?.();
      await settled();
    },
  };
}

/** The end of the work that waits for nothing. */
const settled = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

const NO_CAPTIONS = { outlines: new Int32Array(), blocks: [] };

test("the answer of a chapter comes after its last bitmap, and at once for a chapter with no pictures", async () => {
  await using _run = await videoRun(await pageEngine());
  const worker = await paintWorker({ 1: photo, 2: plain }, 1280, 720);
  expect(worker.told).toEqual(["canvas"]);
  await worker.add(0, 1);
  expect(worker.jobs).toHaveLength(1);
  // The next messages do not wait for the bitmaps.
  await worker.add(1, 2);
  expect(worker.told).toEqual(["canvas", 'add {"index":1,"id":2}']);
  await worker.answer();
  expect(worker.told).toEqual(["canvas", 'add {"index":1,"id":2}', 'add {"index":0,"id":1}']);
  // A scene that the videos dropped: nothing, and the state after it corrects the page.
  await worker.add(2, 9);
  expect(worker.told).toHaveLength(3);
});

test("the next bitmaps are those of the chapter that shows, then of the chapters after it", async () => {
  await using _run = await videoRun(await pageEngine());
  const worker = await paintWorker({ 1: photo, 2: photo, 3: photo, 4: photo }, 1280, 720);
  for (const [index, id] of [1, 2, 3, 4].entries()) await worker.add(index, id);
  await worker.send({ kind: "show", index: 2, seconds: 0, ambientSeconds: 0, behind: "world" }, "show");
  for (let i = 0; i < 4; i++) await worker.answer();
  expect(worker.told.slice(1)).toEqual([
    'add {"index":0,"id":1}',
    'add {"index":2,"id":3}',
    'add {"index":3,"id":4}',
    'add {"index":1,"id":2}',
  ]);
});

test("a chapter that is dropped gives no notice, and its bitmaps are closed", async () => {
  await using _run = await videoRun(await pageEngine());
  const worker = await paintWorker({ 1: photo, 2: photo }, 1280, 720);
  await worker.add(0, 1);
  await worker.send({ kind: "remove", index: 0 }, "remove");
  expect(worker.told).toEqual(["canvas", "add"]);
  await worker.answer();
  expect(worker.closed).toEqual(worker.jobs);
  await worker.add(0, 2);
  await worker.answer();
  expect(worker.closed).toHaveLength(1);
  await worker.send({ kind: "remove", index: 0 }, "remove");
  expect(worker.closed).toEqual(worker.jobs);
});

test("a larger stage keeps the old bitmaps until the new ones are there; a smaller one, and a picture with a share of its pixels, ask for none", async () => {
  await using _run = await videoRun(await pageEngine());
  const worker = await paintWorker({ 1: photo }, 640, 360);
  await worker.add(0, 1);
  await worker.answer();
  await worker.send({ kind: "size", width: 640, height: 360, share: 0.5 }, "half");
  await worker.send({ kind: "size", width: 640, height: 360, share: 1 }, "whole");
  expect(worker.jobs).toHaveLength(1);
  expect(worker.told).toContain("whole");
  await worker.send({ kind: "size", width: 1280, height: 720, share: 1 }, "larger");
  expect(worker.jobs).toHaveLength(2);
  expect(worker.closed).toEqual([]);
  expect(worker.told).not.toContain("larger");
  await worker.answer();
  expect(worker.closed).toEqual([worker.jobs[0]]);
  expect(worker.told).toContain("larger");
  await worker.send({ kind: "size", width: 320, height: 180, share: 1 }, "smaller");
  expect(worker.jobs).toHaveLength(2);
  expect(worker.told).toContain("smaller");
});

// Before the slide decode test below gives one: this module's slide canvas is still none here.
// A `show` that reaches the worker before any canvas (a page unmounted by a view toggle while
// its chapter loaded, #1386) paints nothing, as a `show` whose bytes never came does, instead
// of failing with "the slide canvas is not given yet".
test("a slide show before any canvas is given paints nothing instead of failing (#1386)", async () => {
  await using _run = await videoRun(await pageEngine());
  if (bad == null) throw new Error("the bad scene was not made");
  slideChapter(taskCapabilities, { key: "chapter-early", scene: structuredClone(bad), texts: null });
  await expect(
    slide(taskCapabilities, {
      kind: "show",
      key: "chapter-early",
      seconds: 0,
      ambientSeconds: 0,
      textSeconds: null,
    }),
  ).resolves.toBeUndefined();
});

test("a slide whose picture does not decode fails the slide task with the decode message (#1326)", async () => {
  await using _run = await videoRun(await pageEngine());
  if (bad == null) throw new Error("the bad scene was not made");
  await slide(taskCapabilities, { kind: "canvas", canvas: fakeCanvas(), width: 1280, height: 720 });
  slideChapter(taskCapabilities, { key: "chapter-1", scene: structuredClone(bad), texts: null });
  await expect(
    slide(taskCapabilities, {
      kind: "show",
      key: "chapter-1",
      seconds: 0,
      ambientSeconds: 0,
      textSeconds: null,
    }),
  ).rejects.toThrow(/^a picture of the video: PNG:/);
});

test("the take task loads the sampler module one time, kept in the runStorage of their worker", async () => {
  await using _run = await videoRun(await pageEngine());
  for (let i = 0; i < 3; i++) {
    await take(taskCapabilities, { kind: "clear" });
  }
  expect(samplerMakes).toBe(1);
});
