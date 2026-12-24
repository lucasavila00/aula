import { describe, expect, test } from "vitest";

import { AulaChapter, AulaThumbnail, AulaVideo, m, paragraph, say, show, videoRun } from "@beff/aula";
import { getSamplerMemoized, videoScript, type SceneFile } from "aula-engine";
import type { VideoScript } from "aula-engine/contract";

import { Capabilities } from "@beff/diy";
import { bundledRepositoryHost, type LoadFile, loadBuiltVideos, loadProject } from "aula-project";

import { type BuildWorkerCapabilities, type BuildWorkerIo, buildHost } from "../../src/build/host.ts";
import { type NarratorWorkers, portNarrator } from "../../src/narrator/port.ts";
import type { NarratorAnswer, NarratorRequest } from "../../src/narrator/protocol.ts";
import type { SlideChapterBytes } from "../../src/render/protocol.ts";
import type { FromBuild, LoadStage } from "../../src/build/protocol.ts";
import { manifestText } from "../fixtures/manifest.ts";
import { pageEngine } from "aula-engine/test";

/** The output frames of the scene `scene`, read by the sampler. */
async function framesOf(scene: SceneFile): Promise<number> {
  using loaded = (await getSamplerMemoized(await pageEngine())).load(scene);
  return loaded.info.frames;
}

/** The root bag of a test. */
const tested = await pageEngine();

/** The clock of the tests: the time stands still. */
const stillClock = {
  now: () => 0,
  wall: () => 0,
  timeout: () => new AbortController().signal,
  pause: () => Promise.resolve(),
  after: () => ({ [Symbol.dispose]: () => undefined }),
};

/** The exports of the synthetic entry of a bundle besides its default: the `aula.json` of the
 * repository and its theme. */
const ROOT_EXPORTS = {
  __aulaJson: {
    file: "aula.json",
    entry: "./video.ts",
    theme: "./theme.ts",
    entryPath: "video.ts",
    themePath: "theme.ts",
    language: "en",
    warningsAreErrors: false,
  },
  __aulaTheme: {},
};

/** The manifest of the bundle of the video `demo`: its entry file, which the fake modules give. */
const MANIFEST = manifestText({
  code: { formulas: { chapters: false, thumbnail: false }, script: "script.json", entry: "code/site-abc.js" },
});

/** What the build of a test asked of the page: the kind of each question about its files, and each
 * stage of a load. */
interface Asked {
  questions: string[];
  stages: LoadStage[];
}

/** Nothing asked yet. */
const nothingAsked = (): Asked => ({ questions: [], stages: [] });

/** The workers of the narrator of a test: one of each. */
const ONE_WORKER: NarratorWorkers = { aulaVoice: 1, phonon: 1 };

/** The script file of the bundle of the video that `modules` gives, as `aula build` writes it. */
async function scriptOf(modules: LoadFile): Promise<VideoScript> {
  const host = bundledRepositoryHost(() => []);
  const loaded = await loadBuiltVideos(tested, { entry: "code/site-abc.js" }, host, modules);
  const [video] = loaded._tag === "Right" ? loaded.right.videos : [];
  if (video == null) throw new Error("the modules have no video");
  const project = await loadProject(tested, video, host);
  const script = project._tag === "Right" ? project.right.script() : project;
  if (script._tag === "Left") throw new Error("the video has no script");
  return videoScript(script.right.script);
}

/** The bag of the build of a test: the engine of the tests, a clock that stands still, the files
 * of the page (the bundle of the video `demo`: `MANIFEST` and its script, and no other file), the modules `modules`, the narrator at
 * the other end of `narrator` with `workers`, and no music. */
function buildBag(
  modules: LoadFile,
  asked: Asked,
  narrator: MessagePort,
  workers: NarratorWorkers,
): BuildWorkerCapabilities {
  return Capabilities.create<BuildWorkerIo>({
    ...tested,
    clock: stillClock,
    repository: {
      videos: () => {
        asked.questions.push("videos");
        return Promise.resolve({
          aula: "0.34.0",
          videos: [{ id: "demo", bundle: "demo/", manifest: "aula-bundle-0a1b2c3d.json" }],
        });
      },
      file: async (_video, path) => {
        asked.questions.push(path);
        if (path === "aula-bundle-0a1b2c3d.json") return new TextEncoder().encode(MANIFEST);
        if (path === "script.json") return new TextEncoder().encode(JSON.stringify(await scriptOf(modules)));
        throw new Error(`no ${path}`);
      },
    },
    modules,
    stage: (stage) => {
      asked.stages.push(stage);
    },
    voice: portNarrator(narrator, workers),
  });
}

describe("buildHost", () => {
  test.each([
    ["aula/george", 3],
    ["phonon/maeve", 2],
  ] as const)("with %s, the build has as many requests in work as the voice has workers", async (voice, count) => {
    await using _run = await videoRun(await pageEngine());
    const chapter = AulaChapter({
      id: "many",
      heading: say`Many`,
      metaphor: "a list",
      camera: "off",
      timeline: () => [
        paragraph({}, {}),
        say`One goes.`,
        paragraph({}, {}),
        say`Two goes.`,
        paragraph({}, {}),
        say`Three goes.`,
      ],
    });
    const project = AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "demo",
      music: false,
      title: say`Demo`,
      chapters: [() => Promise.resolve({ default: chapter })],
    });
    const narrator = new MessageChannel();
    /** The requests that the narrator got: each one stays in work until the test answers it. */
    const requests: NarratorRequest[] = [];
    narrator.port2.addEventListener("message", (event: MessageEvent<NarratorRequest>) => {
      requests.push(event.data);
    });
    narrator.port2.start();
    const send = buildHost(
      buildBag(
        () => Promise.resolve({ url: "blob:built", exports: { ...ROOT_EXPORTS, default: project } }),
        nothingAsked(),
        narrator.port1,
        { aulaVoice: 3, phonon: 2 },
      ),
      () => undefined,
      () => undefined,
      { picked: voice },
    );
    send({ kind: "watch", watch: 1, name: "demo" });
    // The title and the 4 cues of the chapter wait for a worker: only `count` go to the narrator.
    await expect.poll(() => requests.length).toBe(count);
    // A speech frees one worker: one more request.
    const [first] = requests;
    if (first?.kind !== "speak") throw new Error("no request for a speech");
    const words = Uint32Array.from(first.sentence.words, (_, i) => i * 2400);
    const answer: NarratorAnswer = {
      kind: "speech",
      id: first.id,
      speech: { samples: new Float32Array(24_000), words },
    };
    narrator.port2.postMessage(answer);
    await expect.poll(() => requests.length).toBe(count + 1);
    narrator.port1.close();
    narrator.port2.close();
  });

  test("the thumbnail modules of a wave are all asked for before the build draws any of them", async () => {
    await using _run = await videoRun(await pageEngine());
    const modules: ReturnType<typeof Promise.withResolvers<{ default: AulaThumbnail }>>[] = [];
    const project = AulaVideo({
      thumbnail: () => {
        const module = Promise.withResolvers<{ default: AulaThumbnail }>();
        modules.push(module);
        return module.promise;
      },
      id: "demo",
      music: false,
      title: say`Demo`,
      chapters: [],
    });
    const drawn: number[] = [];
    const send = buildHost(
      buildBag(
        () => Promise.resolve({ url: "blob:built", exports: { ...ROOT_EXPORTS, default: project } }),
        nothingAsked(),
        new MessageChannel().port1,
        ONE_WORKER,
      ),
      (message) => {
        if (message.kind === "thumbnailed") drawn.push(message.id);
      },
      () => undefined,
      { picked: null },
    );
    send({ kind: "thumbnail", id: 1, name: "demo" });
    send({ kind: "thumbnail", id: 2, name: "demo" });
    await expect.poll(() => modules.length).toBe(2);
    // The first module is ready, but the build waits for the second module before drawing either.
    modules[0]?.resolve({ default: AulaThumbnail(() => m.Circle()) });
    await Promise.resolve();
    expect(drawn).toEqual([]);
    modules[1]?.resolve({ default: AulaThumbnail(() => m.Circle()) });
    await expect.poll(() => drawn.toSorted((a, b) => a - b)).toEqual([1, 2]);
  });

  test("the stills of a chapter (#1265): its scene on the estimated clock, the frame of each paragraph's still in it, and the notes of its show rows; a chapter that the video does not have has none", async () => {
    await using _run = await videoRun(await pageEngine());
    const chapter = AulaChapter({
      id: "dots",
      heading: say`Dots`,
      metaphor: "dots",
      camera: "off",
      timeline: () => [
        paragraph({}, {}),
        say`A dot appears.`,
        show`a dot fades in``25%`((s) => s.play(m.FadeIn(m.Circle({ radius: 1 })))),
        paragraph({}, {}),
        say`It stays.`,
      ],
    });
    const project = AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "demo",
      music: false,
      title: say`Demo`,
      chapters: [() => Promise.resolve({ default: chapter })],
    });
    const stilled = new Map<number, Extract<FromBuild, { kind: "stilled" }>>();
    const send = buildHost(
      buildBag(
        () => Promise.resolve({ url: "blob:built", exports: { ...ROOT_EXPORTS, default: project } }),
        nothingAsked(),
        new MessageChannel().port1,
        ONE_WORKER,
      ),
      (message) => {
        if (message.kind === "stilled") stilled.set(message.id, message);
      },
      () => undefined,
      { picked: null },
    );
    send({ kind: "stills", id: 1, name: "demo", chapter: 0 });
    send({ kind: "stills", id: 2, name: "demo", chapter: 1 });
    await expect.poll(() => stilled.size).toBe(2);
    const stills = stilled.get(1)?.stills;
    if (!stills) throw new Error("no stills of chapter 1");
    expect(stills.alts).toEqual(["a dot fades in", ""]);
    const frames = await framesOf(stills.scene);
    const [first, second] = stills.frames;
    if (first == null || second == null) throw new Error("no frame of a paragraph");
    // The first still is in the scene, before the second, which is its last frame.
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(second);
    expect(second).toBe(frames - 1);
    expect(stilled.get(2)?.stills).toBeNull();
  });

  test("the slides of a chapter (#1324): its scene and text scenes go straight to the render worker under the page's key, and the page gets only what it shows", async () => {
    await using _run = await videoRun(await pageEngine());
    const chapter = AulaChapter({
      id: "dots",
      heading: say`Dots`,
      metaphor: "dots",
      camera: "off",
      timeline: () => [paragraph({}, {}), say`A dot appears.`, paragraph({}, {}), say`It stays.`],
    });
    const project = AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "demo",
      music: false,
      title: say`Demo`,
      chapters: [() => Promise.resolve({ default: chapter })],
    });
    const sent: SlideChapterBytes[] = [];
    const slided = Promise.withResolvers<Extract<FromBuild, { kind: "slided" }>>();
    const send = buildHost(
      buildBag(
        () => Promise.resolve({ url: "blob:built", exports: { ...ROOT_EXPORTS, default: project } }),
        nothingAsked(),
        new MessageChannel().port1,
        ONE_WORKER,
      ),
      (message) => {
        if (message.kind === "slided") slided.resolve(message);
      },
      (message) => {
        sent.push(message);
      },
      { picked: null },
    );

    send({ kind: "slides", id: 1, name: "demo", chapter: 1, key: "key-1" });
    const message = await slided.promise;
    // The bytes went to the render worker, under the page's key, before the page was told.
    expect(sent).toHaveLength(1);
    expect(sent[0]?.key).toBe("key-1");
    expect(sent[0]?.scene.bytes.byteLength).toBeGreaterThan(0);
    expect(sent[0]?.texts?.bytes.byteLength).toBeGreaterThan(0);
    // The page got only what it shows: no scene, no text bytes.
    expect(message.slides).not.toBeNull();
    expect(message.slides?.key).toBe("key-1");
    expect(message.slides?.textFrames).toEqual([0, 6]);
    expect(message.slides?.frames).toHaveLength(2);
    expect("scene" in (message.slides ?? {})).toBe(false);
    expect("texts" in (message.slides ?? {})).toBe(false);
  });
});
