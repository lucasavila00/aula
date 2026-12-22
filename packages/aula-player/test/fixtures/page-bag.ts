// The bag of the page for the tests of its views (the stills, the slides, the whole page): only
// I/O, all of it fake. The ports of the page (`page.channel`) give each message to the other port
// at once, and the build worker's end of each port answers the questions of the views about the
// stills, the thumbnails and the slides. The workers of the pool (`thread.start`) answer each task
// of the render task module. So the views run on their real build client and their real pool.

import { Capabilities } from "@beff/diy";
import type { NarrationLanguage } from "@beff/aula";
import { memoryStorage, PAGE_DATA_ID } from "aula-engine";

import type { ChapterSlidesMeta, ChapterStills, FromBuild, Thumbnailed, ToBuild } from "../../src/build/protocol.ts";
import type { PageCapabilities, PageIo } from "../../src/capabilities.ts";
import type { FromWorker, ToWorker } from "../../src/pool/messages.ts";
import type { ToSlide } from "../../src/render/protocol.ts";

/** A part of the page that a test does not use. */
export const unused = (): never => {
  throw new Error("the test used a part of the page that it does not give");
};

/** A message channel whose ports give each message to the other port at once. */
export function syncChannel(): MessageChannel {
  const listeners: ((event: MessageEvent) => void)[][] = [[], []];
  const port = (mine: 0 | 1) => ({
    postMessage: (data: unknown): void => {
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the listeners read only `data`
      for (const listener of listeners[1 - mine] ?? []) listener({ data } as MessageEvent);
    },
    addEventListener: (_type: "message", listener: (event: MessageEvent) => void): void => {
      listeners[mine]?.push(listener);
    },
    start: () => undefined,
    close: () => undefined,
  });
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the page uses only these members of the ports
  return { port1: port(0), port2: port(1) } as unknown as MessageChannel;
}

/** The answers of the fake build worker to the views. */
interface FakeBuild {
  stills(name: string, chapter: number): Promise<ChapterStills | null | undefined>;
  thumbnail(name: string): Promise<Thumbnailed>;
  slides(name: string, chapter: number, key: string): Promise<ChapterSlidesMeta | null | undefined>;
}

/** The answers of the fake render worker to the tasks of the views. */
interface FakeRender {
  stills(scene: Uint8Array<ArrayBuffer>, frames: number[]): Promise<Blob[]>;
  thumbnail(scene: Uint8Array<ArrayBuffer>): Promise<ImageBitmap>;
  slide(message: ToSlide): Promise<{ frame: number }>;
}

/** The build worker's end of a port of the page: it answers the stills, the thumbnails and the
 * slides that the page asks for. */
function answerBuild(port: MessagePort, build: FakeBuild): void {
  const post = (message: FromBuild): void => {
    port.postMessage(message, []);
  };
  port.addEventListener("message", (event: MessageEvent<ToBuild>) => {
    const message = event.data;
    if (message.kind === "stills")
      void build.stills(message.name, message.chapter).then((stills) => {
        post({ kind: "stilled", id: message.id, stills });
      });
    else if (message.kind === "thumbnail")
      void build.thumbnail(message.name).then((found) => {
        post({ kind: "thumbnailed", id: message.id, ...found });
      });
    else if (message.kind === "slides")
      void build.slides(message.name, message.chapter, message.key).then((slides) => {
        post({ kind: "slided", id: message.id, slides });
      });
  });
}

/** The result of the task `name` of the module `module`: the build lives on its port, so its
 * `open` only starts it; the render tasks are `render`'s. */
function runTask(render: FakeRender, module: string, name: string, arg: unknown): Promise<unknown> {
  if (module === "build") return Promise.resolve(undefined);
  if (module !== "render") throw new Error(`the test's pool has no task module ${module}`);
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the page and the pool write the argument of each task in the same run
  const given = arg as { scene: Uint8Array<ArrayBuffer>; frames: number[] } & ToSlide;
  switch (name) {
    case "stills":
      return render.stills(given.scene, given.frames);
    case "thumbnail":
      return render.thumbnail(given.scene);
    case "slide":
      return render.slide(given);
    default:
      return Promise.resolve(undefined);
  }
}

/** A worker of the pool that runs each task with `render`: it is ready at once. */
function taskWorker(render: FakeRender): Worker {
  let listener: ((event: MessageEvent<FromWorker>) => void) | null | undefined = null;
  const reply = (message: FromWorker): void => {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the pool reads only `data`
    listener?.({ data: message } as MessageEvent<FromWorker>);
  };
  const worker = {
    postMessage: (message: ToWorker): void => {
      if (message.kind !== "task") return;
      void runTask(render, message.module, message.name, message.arg).then((value) => {
        reply({ kind: "result", id: message.id, value, memory: 0 });
      });
    },
    addEventListener: (type: string, listen: (event: MessageEvent<FromWorker>) => void): void => {
      if (type !== "message") return;
      listener = listen;
      queueMicrotask(() => {
        reply({ kind: "ready" });
      });
    },
    terminate: () => undefined,
  };
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the pool uses only these members of a Worker
  return worker as unknown as Worker;
}

/** The JSON of the page's data of a site in `language` whose voices are `voices`. */
export const pageDataJson = (language: NarrationLanguage, voices: readonly string[]): string =>
  JSON.stringify({
    list: "site.json",
    weights: { url: "aula-voice.avw", host: "https://host.example/", name: "aula-voice.avw", bytes: 0, sha256: "" },
    language,
    voices,
    host: { kind: "dev" },
  });

/** A document with only the page's data of a site in `language`, and no splash. */
export function dataDocument(language: NarrationLanguage): Document {
  const document = {
    baseURI: "https://host.example/site/",
    getElementById: (id: string) =>
      id === PAGE_DATA_ID ? { textContent: pageDataJson(language, ["aula/george"]) } : null,
    querySelectorAll: () => [],
  };
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the views read only the page's data and the splash, which it has not
  return document as unknown as Document;
}

/** The parts of the page that a test gives: the others are `unused`. */
export interface FakePage {
  document: Document;
  build: FakeBuild;
  render: FakeRender;
  /** `requestAnimationFrame`. */
  frame?: ((callback: (time: number) => void) => void) | null | undefined;
  /** A URL of a blob. */
  blobUrl?: ((blob: Blob) => Promise<string>) | null | undefined;
  /** The end of a URL of a blob. */
  dropUrl?: ((url: string) => void) | null | undefined;
}

/** The bag of a page with no files and no voice, whose build and render worker are `given`'s. */
export function fakePageBag(given: FakePage): PageCapabilities {
  return Capabilities.create<PageIo>({
    runStorage: memoryStorage(),
    document: given.document,
    files: { files: () => null },
    settings: { getItem: () => null, setItem: () => undefined, removeItem: () => undefined },
    thread: {
      start: () => taskWorker(given.render),
      script: "https://host.example/site/assets/pool-worker.js",
      cores: 2,
      memory: null,
    },
    narrator: { speak: unused },
    http: unused,
    log: { out: () => undefined, write: () => undefined, err: () => undefined },
    clock: { now: unused, wall: unused, timeout: unused, pause: unused, after: unused },
    assets: { packaged: unused, wasm: unused, hosted: unused, cache: { caches: null, subtle: null } },
    audio: {
      resume: unused,
      changed: unused,
      check: unused,
      now: unused,
      heard: unused,
      running: unused,
      send: unused,
      listen: unused,
      volume: unused,
      rate: unused,
      made: unused,
    },
    page: {
      channel: () => {
        const pair = syncChannel();
        answerBuild(pair.port1, given.build);
        return pair;
      },
      frame: given.frame ?? unused,
      blobUrl: given.blobUrl ?? unused,
      dropUrl: given.dropUrl ?? unused,
      holdWake: unused,
      copy: unused,
      reload: unused,
      events: null,
      onServer: unused,
      onError: unused,
      userAgent: "test",
      isolated: true,
      player: "full",
    },
  });
}
