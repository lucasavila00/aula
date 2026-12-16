import { readFileSync } from "node:fs";

import { describe, expect, test } from "vitest";

import { AulaChapter, AulaThumbnail, AulaVideo, m, paragraph, say, show, thumbnailTheme, runEngine } from "@beff/aula";
import { sceneInfo } from "aula-engine";

import type { BuiltWorkspace } from "../../src/capabilities.ts";
import { buildHost } from "../../src/build/host.ts";
import type { NarratorAnswer } from "../../src/narrator/protocol.ts";
import type { SlideChapterBytes } from "../../src/render/protocol.ts";
import type { FilesAnswer, FromBuild, ToBuild } from "../../src/build/protocol.ts";

/** The exports of the synthetic entry of a bundle besides its default: the `aula.json` of the
 * root and its theme. */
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

/** A prebuilt workspace: its entry file, which the fake modules give. */
const BUNDLE: BuiltWorkspace = { name: "site", entry: "code/site-abc.js" };

describe("buildHost", () => {
  test("a prebuilt bundle: the engine loads, then the project, and the list has its root video in a series of one", async () => {
    const stages: string[] = [];
    const listed = Promise.withResolvers<Extract<FromBuild, { kind: "listed" }>>();
    const send = buildHost({
      getEngine: () => Promise.resolve(runEngine()),
      post: (message) => {
        if (message.kind === "stage") stages.push(message.stage);
        if (message.kind === "files") {
          const answer: FilesAnswer =
            message.question.kind === "bundle"
              ? { kind: "bundle", result: { _tag: "Right", right: BUNDLE } }
              : { kind: "bytes", bytes: null };
          const reply: ToBuild = { kind: "files", id: message.id, answer };
          queueMicrotask(() => {
            send(reply);
          });
        }
        if (message.kind === "listed") listed.resolve(message);
      },
      modules: {
        load: () =>
          Promise.resolve({
            url: "blob:prebuilt",
            exports: {
              ...ROOT_EXPORTS,
              default: AulaVideo({
                thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
                id: "demo",
                music: false,
                title: say`Demo`,
                chapters: [],
              }),
            },
          }),
      },
      music: { stems: () => Promise.reject(new Error("no music in this test")) },
      narrator: new MessageChannel().port1,
      voices: { picked: null },
      workers: { aulaVoice: 1, phonon: 1 },
      sendSlides: () => undefined,
      now: () => 0,
    });

    send({ kind: "list", id: 1 });
    const result = await listed.promise;
    expect(stages).toEqual(["engine", "project"]);
    expect(result.videos).toEqual({
      _tag: "Right",
      right: {
        root: "video",
        title: "Demo",
        description: null,
        series: [
          {
            id: "demo",
            title: "Demo",
            description: null,
            videos: [
              { id: "demo", title: "Demo", description: null, chapters: 0, views: ["video", "article", "slides"] },
            ],
          },
        ],
      },
    });
  });

  test("a thumbnail imports only the file that the site bundle names: it asks for no bundle, runs no video and posts no stage", async () => {
    const questions: string[] = [];
    const posted: string[] = [];
    const loaded: string[] = [];
    const thumbnailed = Promise.withResolvers<Extract<FromBuild, { kind: "thumbnailed" }>>();
    const send = buildHost({
      getEngine: () => Promise.resolve(runEngine()),
      post: (message) => {
        posted.push(message.kind);
        if (message.kind === "files") {
          questions.push(message.question.kind);
          const answer: FilesAnswer =
            message.question.kind === "bundle"
              ? { kind: "bundle", result: { _tag: "Right", right: BUNDLE } }
              : { kind: "bytes", bytes: null };
          queueMicrotask(() => {
            send({ kind: "files", id: message.id, answer });
          });
        }
        if (message.kind === "thumbnailed") thumbnailed.resolve(message);
      },
      modules: {
        load: (file) => {
          loaded.push(file);
          return Promise.resolve({
            url: "blob:thumbnail",
            exports: { default: AulaThumbnail((theme) => m.Circle({ color: theme.picture.accent })) },
          });
        },
      },
      music: { stems: () => Promise.reject(new Error("no music in this test")) },
      narrator: new MessageChannel().port1,
      voices: { picked: null },
      workers: { aulaVoice: 1, phonon: 1 },
      sendSlides: () => undefined,
      now: () => 0,
    });

    const theme = thumbnailTheme(m.theme);
    send({
      kind: "thumbnail",
      id: 7,
      name: "demo",
      thumbnail: { file: "code/thumbnail-abc.js", theme, language: "en" },
    });
    const result = await thumbnailed.promise;
    expect(result.problem).toBeNull();
    expect(sceneInfo(new Uint8Array(result.scene ?? new ArrayBuffer(0))).frames).toBeGreaterThanOrEqual(1);
    // The file of the thumbnail and nothing else: not the entry file, so no video and no
    // `script()` runs. The build waits for the engine and MathJax only: no load, so no stage
    // and no question of the bundle (the G2P data waits for a load).
    expect(loaded).toEqual(["code/thumbnail-abc.js"]);
    expect(questions).not.toContain("bundle");
    expect(posted).not.toContain("stage");
  });

  test("no files (the page answers no bundle): the list is empty", async () => {
    const listed = Promise.withResolvers<Extract<FromBuild, { kind: "listed" }>>();
    const send = buildHost({
      getEngine: () => Promise.resolve(runEngine()),
      post: (message) => {
        if (message.kind === "files") {
          const answer: FilesAnswer =
            message.question.kind === "bundle" ? { kind: "bundle", result: null } : { kind: "bytes", bytes: null };
          const reply: ToBuild = { kind: "files", id: message.id, answer };
          queueMicrotask(() => {
            send(reply);
          });
        }
        if (message.kind === "listed") listed.resolve(message);
      },
      modules: { load: () => Promise.reject(new Error("no bundle to load")) },
      music: { stems: () => Promise.reject(new Error("no music in this test")) },
      narrator: new MessageChannel().port1,
      voices: { picked: null },
      workers: { aulaVoice: 1, phonon: 1 },
      sendSlides: () => undefined,
      now: () => 0,
    });

    send({ kind: "list", id: 2 });
    const result = await listed.promise;
    expect(result.videos).toEqual({
      _tag: "Right",
      right: { root: "series", title: "", description: null, series: [] },
    });
  });

  test("timing warnings are omitted from the page state message", async () => {
    const states: Extract<FromBuild, { kind: "state" }>[] = [];
    const send = buildHost({
      getEngine: () => Promise.resolve(runEngine()),
      post: (message) => {
        if (message.kind === "state") states.push(message);
        if (message.kind === "files") {
          const answer: FilesAnswer =
            message.question.kind === "bundle"
              ? { kind: "bundle", result: { _tag: "Right", right: BUNDLE } }
              : { kind: "bytes", bytes: null };
          const reply: ToBuild = { kind: "files", id: message.id, answer };
          queueMicrotask(() => {
            send(reply);
          });
        }
      },
      modules: {
        load: () =>
          Promise.resolve({
            url: "blob:prebuilt",
            exports: {
              ...ROOT_EXPORTS,
              default: AulaVideo({
                thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
                id: "demo",
                music: false,
                title: say`Demo`,
                chapters: [],
              }),
            },
          }),
      },
      music: { stems: () => Promise.reject(new Error("no music in this test")) },
      narrator: new MessageChannel().port1,
      voices: { picked: null },
      workers: { aulaVoice: 1, phonon: 1 },
      sendSlides: () => undefined,
      now: () => 0,
    });

    send({ kind: "watch", watch: 1, name: "demo" });
    await expect.poll(() => states.length).toBeGreaterThan(0);
    expect(states.every((message) => !("warnings" in message.state))).toBe(true);
  });

  test.each([
    ["aula/aula", 3],
    ["phonon/maeve", 2],
  ] as const)("with %s, the build has as many requests in work as the voice has workers", async (voice, count) => {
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
      chapters: [chapter],
    });
    const narrator = new MessageChannel();
    /** The requests that the narrator got: each one stays in work until the test answers it. */
    const requests: { id: number; words: string[] }[] = [];
    narrator.port2.addEventListener("message", (event: MessageEvent<{ id: number; words: string[] }>) => {
      requests.push(event.data);
    });
    narrator.port2.start();
    const send = buildHost({
      getEngine: () => Promise.resolve(runEngine()),
      post: (message) => {
        if (message.kind === "files") {
          const answer: FilesAnswer =
            message.question.kind === "bundle"
              ? { kind: "bundle", result: { _tag: "Right", right: BUNDLE } }
              : { kind: "bytes", bytes: null };
          const reply: ToBuild = { kind: "files", id: message.id, answer };
          queueMicrotask(() => {
            send(reply);
          });
        }
      },
      modules: {
        load: () => Promise.resolve({ url: "blob:prebuilt", exports: { ...ROOT_EXPORTS, default: project } }),
      },
      music: { stems: () => Promise.reject(new Error("no music in this test")) },
      narrator: narrator.port1,
      voices: { picked: voice },
      workers: { aulaVoice: 3, phonon: 2 },
      sendSlides: () => undefined,
      now: () => 0,
    });
    send({ kind: "watch", watch: 1, name: "demo" });
    // The title and the 4 cues of the chapter wait for a worker: only `count` go to the narrator.
    await expect.poll(() => requests.length).toBe(count);
    // A speech frees one worker: one more request.
    const [first] = requests;
    if (!first) throw new Error("no request");
    const words = first.words.map((_, i) => i * 2400);
    const answer: NarratorAnswer = {
      kind: "speech",
      id: first.id,
      samples: new Float32Array(24_000),
      sampleRate: 24_000,
      sentences: null,
      words,
    };
    narrator.port2.postMessage(answer);
    await expect.poll(() => requests.length).toBe(count + 1);
    narrator.port1.close();
    narrator.port2.close();
  });

  test("the stills of a chapter (#1265): its scene on the estimated clock, the frame of each paragraph's still in it, and the notes of its show rows; a chapter that the video does not have has none", async () => {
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
      chapters: [chapter],
    });
    const stilled = new Map<number, Extract<FromBuild, { kind: "stilled" }>>();
    const send = buildHost({
      getEngine: () => Promise.resolve(runEngine()),
      post: (message) => {
        if (message.kind === "stilled") stilled.set(message.id, message);
        if (message.kind === "files") {
          const answer: FilesAnswer =
            message.question.kind === "bundle"
              ? { kind: "bundle", result: { _tag: "Right", right: BUNDLE } }
              : { kind: "bytes", bytes: null };
          const reply: ToBuild = { kind: "files", id: message.id, answer };
          queueMicrotask(() => {
            send(reply);
          });
        }
      },
      modules: {
        load: () => Promise.resolve({ url: "blob:prebuilt", exports: { ...ROOT_EXPORTS, default: project } }),
      },
      music: { stems: () => Promise.reject(new Error("no music in this test")) },
      narrator: new MessageChannel().port1,
      voices: { picked: null },
      workers: { aulaVoice: 1, phonon: 1 },
      sendSlides: () => undefined,
      now: () => 0,
    });
    send({ kind: "stills", id: 1, name: "demo", chapter: 0 });
    send({ kind: "stills", id: 2, name: "demo", chapter: 1 });
    await expect.poll(() => stilled.size).toBe(2);
    const stills = stilled.get(1)?.stills;
    if (!stills) throw new Error("no stills of chapter 1");
    expect(stills.alts).toEqual(["a dot fades in", ""]);
    const frames = sceneInfo(stills.scene).frames;
    const [first, second] = stills.frames;
    if (first == null || second == null) throw new Error("no frame of a paragraph");
    // The first still is in the scene, before the second, which is its last frame.
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(second);
    expect(second).toBe(frames - 1);
    expect(stilled.get(2)?.stills).toBeNull();
  });

  test("the slides of a chapter (#1324): its scene and text scenes go straight to the render worker under the page's key, and the page gets only what it shows", async () => {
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
      chapters: [chapter],
    });
    const sent: SlideChapterBytes[] = [];
    const slided = Promise.withResolvers<Extract<FromBuild, { kind: "slided" }>>();
    const send = buildHost({
      getEngine: () => Promise.resolve(runEngine()),
      post: (message) => {
        if (message.kind === "files") {
          const answer: FilesAnswer =
            message.question.kind === "bundle"
              ? { kind: "bundle", result: { _tag: "Right", right: BUNDLE } }
              : { kind: "bytes", bytes: null };
          const reply: ToBuild = { kind: "files", id: message.id, answer };
          queueMicrotask(() => {
            send(reply);
          });
        }
        if (message.kind === "slided") slided.resolve(message);
      },
      sendSlides: (message) => {
        sent.push(message);
      },
      modules: {
        load: () => Promise.resolve({ url: "blob:prebuilt", exports: { ...ROOT_EXPORTS, default: project } }),
      },
      music: { stems: () => Promise.reject(new Error("no music in this test")) },
      narrator: new MessageChannel().port1,
      voices: { picked: null },
      workers: { aulaVoice: 1, phonon: 1 },
      now: () => 0,
    });

    send({ kind: "slides", id: 1, name: "demo", chapter: 1, key: "key-1" });
    const message = await slided.promise;
    // The bytes went to the render worker, under the page's key, before the page was told.
    expect(sent).toHaveLength(1);
    expect(sent[0]?.key).toBe("key-1");
    expect(sent[0]?.scene.byteLength).toBeGreaterThan(0);
    expect(sent[0]?.texts.map((text) => text.textKey)).toEqual(["key-1#0", "key-1#1"]);
    // The page got only what it shows: no scene, no text bytes.
    expect(message.slides).not.toBeNull();
    expect(message.slides?.key).toBe("key-1");
    expect(message.slides?.textKeys).toEqual(["key-1#0", "key-1#1"]);
    expect(message.slides?.frames).toHaveLength(2);
    expect("scene" in (message.slides ?? {})).toBe(false);
    expect("texts" in (message.slides ?? {})).toBe(false);
  });

  test("the slides page copies no scene bytes and posts no chapter scene (#1324)", () => {
    const source = readFileSync(new URL("../../src/pages/slides.tsx", import.meta.url), "utf8");
    expect(source).not.toContain(".slice()");
    expect(source).not.toContain("scene:");
    expect(source).not.toContain("data.texts");
  });
});
