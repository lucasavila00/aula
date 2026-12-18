// The render task (render-task.ts) in Node, with plain fakes for its worker globals: a picture
// that does not decode must fail the texture task and the slide task with the decode message
// (#1326), so the pool's error path shows it — not a frame or slide with the picture missing.

import { readFileSync } from "node:fs";

import {
  AulaChapter,
  AulaThumbnail,
  AulaVideo,
  m,
  paragraph,
  readChapter,
  renderChapter,
  say,
  show,
  videoRun,
} from "@beff/aula";
import {
  estimateNarration,
  fileAsset,
  type FileUrl,
  getG2pMemoized,
  type Host,
  narrationScript,
  getSamplerMemoized,
  stackFrames,
  memoryStorage,
} from "aula-engine";
import { SAMPLER } from "aula-engine/capability";
import { beforeAll, expect, test } from "vitest";
import { lazy, resolvedVideo } from "../test-inputs.ts";
import { nodeEngine } from "@beff/aula/node";

/** The root bag of a test. */
const tested = await nodeEngine();

/** The engine of the tests. */
const engine = await getG2pMemoized(tested);
/** The lazies of the tests: they live as long as the test file. */
/** The number of compiles of the sampler module. */
let samplerMakes = 0;
/** The capabilities of a render task: the engine and the sampler module, made on their first use,
 * with the compiles of the sampler counted. */
const taskCapabilities = {
  ...tested,
  runStorage: memoryStorage(),
  assets: {
    ...tested.assets,
    wasm: (url: FileUrl) => {
      if (url.href === SAMPLER.href) samplerMakes += 1;
      return tested.assets.wasm(url);
    },
  },
};

// render-task.ts is a worker task module: it sets `aulaPaintTimes` on its `self` at its first task, and
// Node has no `self`. Give it the worker scope's self (this realm) before importing it.
// oxlint-disable-next-line no-restricted-globals -- the test is the worker scope of render-task.ts, a task module that touches its globals (oxlint.config.ts)
Reflect.set(globalThis, "self", globalThis);
const { scenePort, slide, slidePort, take } = await import("../../src/render/render-task.ts");

/** The photo of the image-scene example, as the one file of `photoHost` (as in still.test.ts). */
const PHOTO = new Uint8Array(
  readFileSync(new URL("../../../../fixtures/image-scene/pictures/photo.png", import.meta.url)),
);

/** A host whose one file is `photo.png`, as in picture.test.ts of the core. */
const photoHost: Host = {
  frames: (made: Error) => stackFrames(engine, made),
  name: (file) => file,
  exists: () => true,
  media: (file) => (file === "photo.png" ? { size: PHOTO.length, read: () => PHOTO } : undefined),
};

/** The scene with the photo's bytes after its PNG signature zeroed, so the sampler's PNG
 * decoder faults when a task makes its texture. */
let bad: Uint8Array<ArrayBuffer> | undefined | null;

beforeAll(async () => {
  await using run = await videoRun(await nodeEngine());
  const chapter = AulaChapter({
    id: "bank",
    heading: say`A bank in two columns`,
    metaphor: "two columns",
    camera: "off",
    timeline: () => [
      paragraph({}, {}),
      say`A photo appears.`,
      show`a photo fades in``25%`((s) => {
        s.play(m.FadeIn(m.Image(fileAsset("photo.png"))));
      }),
    ],
  });
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "still",
      music: false,
      title: say`Still`,
      chapters: [lazy(chapter)],
    }),
  );
  const read = readChapter(project, 1, { host: photoHost });
  if (read.value == null) throw new Error("chapter 1 did not read");
  const drawn = renderChapter(project, 1, {
    host: photoHost,
    narration: estimateNarration(engine, narrationScript(engine, project, [read.value])[1] ?? [], "en"),
  });
  const good = drawn.value?.scene;
  if (good == null) throw new Error("chapter 1 did not draw");
  bad = new Uint8Array(good);
  using loaded = (await getSamplerMemoized(tested)).load(bad);
  const picture = loaded.info.pictures[0];
  if (picture == null) throw new Error("the scene has no picture");
  bad.fill(0, picture.at + 8, picture.at + picture.length);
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

test("the player's texture task fails with the decode message, and fails again instead of never retrying the picture (#1326)", async () => {
  await using run = await videoRun(await nodeEngine());
  if (bad == null) throw new Error("the bad scene was not made");
  const channel = new MessageChannel();
  await scenePort(taskCapabilities, { port: channel.port2 });
  await take(taskCapabilities, { kind: "canvas", canvas: fakeCanvas(), width: 1280, height: 720 });
  channel.port1.postMessage({ id: 1, scene: bad.slice() });
  await take(taskCapabilities, { kind: "add", index: 0, id: 1, captions: [] });
  await expect(take(taskCapabilities, { kind: "texture" })).rejects.toThrow(/^picture 0: PNG:/);
  // No `serves` of Infinity: the next texture task meets the same fault, not silence.
  await expect(take(taskCapabilities, { kind: "texture" })).rejects.toThrow(/^picture 0: PNG:/);
  await take(taskCapabilities, { kind: "clear" });
  channel.port1.close();
  channel.port2.close();
});

// Before the slide decode test below gives one: this module's slide canvas is still none here.
// A `show` that reaches the worker before any canvas (a page unmounted by a view toggle while
// its chapter loaded, #1386) paints nothing, as a `show` whose bytes never came does, instead
// of failing with "the slide canvas is not given yet".
test("a slide show before any canvas is given paints nothing instead of failing (#1386)", async () => {
  await using run = await videoRun(await nodeEngine());
  if (bad == null) throw new Error("the bad scene was not made");
  const channel = new MessageChannel();
  await slidePort(taskCapabilities, { port: channel.port2 });
  channel.port1.postMessage({ kind: "chapter", key: "chapter-early", scene: bad.slice(), texts: [] });
  await expect(
    slide(taskCapabilities, { kind: "show", key: "chapter-early", frame: 0, camera: 0, chrome: false, textKey: null }),
  ).resolves.toEqual({ frame: 0 });
  await slide(taskCapabilities, { kind: "forget" });
  channel.port1.close();
  channel.port2.close();
});

test("a slide whose picture does not decode fails the slide task with the decode message (#1326)", async () => {
  await using run = await videoRun(await nodeEngine());
  if (bad == null) throw new Error("the bad scene was not made");
  const channel = new MessageChannel();
  await slidePort(taskCapabilities, { port: channel.port2 });
  await slide(taskCapabilities, { kind: "canvas", canvas: fakeCanvas(), width: 1280, height: 720 });
  channel.port1.postMessage({ kind: "chapter", key: "chapter-1", scene: bad.slice(), texts: [] });
  await expect(
    slide(taskCapabilities, { kind: "show", key: "chapter-1", frame: 0, camera: 0, chrome: false, textKey: null }),
  ).rejects.toThrow(/^picture 0: PNG:/);
  await slide(taskCapabilities, { kind: "forget" });
  channel.port1.close();
  channel.port2.close();
});

test("the take and slide tasks load the sampler module one time, kept in the runStorage of their worker", async () => {
  await using run = await videoRun(await nodeEngine());
  for (let i = 0; i < 3; i++) {
    await take(taskCapabilities, { kind: "clear" });
    await slide(taskCapabilities, { kind: "forget" });
  }
  expect(samplerMakes).toBe(1);
});
