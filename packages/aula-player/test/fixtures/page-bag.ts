// The bag of the page for the tests of its views (the stills, the slides, the whole page): only
// I/O, all of it fake. The ports of the page (`page.channel`) give each message to the other port
// at once, and the videos' end of each port answers the questions of the views about the
// stills, the thumbnails and the slides. The paint worker (`thread.start`) answers each call of the render tasks. So the
// views run on their real client of the videos and their real calls.

import { Capabilities } from "@beff/diy";
import type { NarrationLanguage } from "@beff/aula";
import { memoryStorage, PAGE_DATA_ID, type SceneFile } from "aula-engine";
import type { ParagraphTimes } from "aula-engine/contract";

import type { FilesLike, PageCapabilities, PageIo } from "../../src/capabilities.ts";
import type { ToSlide } from "../../src/render/protocol.ts";
import type { ChapterSlidesMeta, ChapterStills, FromVideos, ToVideos } from "../../src/saved/protocol.ts";
import type { FromWorker, ToWorker } from "../../src/workers/calls.ts";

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

/** The answers of the fake videos to the views. */
interface FakeVideos {
  stills(name: string, chapter: number): Promise<ChapterStills | null | undefined>;
  thumbnail(name: string): Promise<SceneFile>;
  slides(name: string, chapter: number, key: string): Promise<ChapterSlidesMeta>;
}

/** The answers of the fake paint worker to the calls of the views. */
interface FakeRender {
  stills(scene: SceneFile, frames: number[]): Promise<Blob[]>;
  thumbnail(scene: SceneFile): Promise<ImageBitmap>;
  slide(message: ToSlide): Promise<{ frame: number }>;
}

/** The videos' end of a port of the page: it answers the stills, the thumbnails and the
 * slides that the page asks for. */
function answerVideos(port: MessagePort, videos: FakeVideos): void {
  const post = (message: FromVideos): void => {
    port.postMessage(message, []);
  };
  port.addEventListener("message", (event: MessageEvent<ToVideos>) => {
    const message = event.data;
    if (message.kind === "stills")
      void videos.stills(message.name, message.chapter).then((stills) => {
        post({ kind: "stilled", id: message.id, stills });
      });
    else if (message.kind === "thumbnail")
      void videos.thumbnail(message.name).then((scene) => {
        post({ kind: "thumbnailed", id: message.id, scene });
      });
    else if (message.kind === "slides")
      void videos.slides(message.name, message.chapter, message.key).then((slides) => {
        post({ kind: "slided", id: message.id, slides });
      });
  });
}

/** The result of the function `name` of the paint worker: the videos live on their port, so their
 * `open` does nothing; the render tasks are `render`'s. */
function runCall(render: FakeRender, name: string, arg: unknown): Promise<unknown> {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the page writes the argument of each call in the same run
  const given = arg as { scene: SceneFile; frames: number[] } & ToSlide;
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

/** A paint worker that runs each call with `render`: it listens at once. */
function paintWorker(render: FakeRender): Worker {
  let listener: ((event: MessageEvent<FromWorker>) => void) | null | undefined = null;
  const reply = (message: FromWorker): void => {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the page reads only `data`
    listener?.({ data: message } as MessageEvent<FromWorker>);
  };
  const worker = {
    postMessage: (message: ToWorker): void => {
      if (message.kind !== "call") return;
      void runCall(render, message.name, message.arg).then((value) => {
        reply({ kind: "result", id: message.id, value });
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
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the page uses only these members of a Worker
  return worker as unknown as Worker;
}

/** The JSON of the page's data of a site in `language`. */
export const pageDataJson = (language: NarrationLanguage): string =>
  JSON.stringify({
    list: "site.json",
    language,
    host: { kind: "static", version: "ab", saved: { videos: {}, mixFolder: "aula-mix/" } },
  });

/** A document with only the page's data of a site in `language`, and no splash. */
export function dataDocument(language: NarrationLanguage): Document {
  const document = {
    baseURI: "https://host.example/site/",
    getElementById: (id: string) => (id === PAGE_DATA_ID ? { textContent: pageDataJson(language) } : null),
    querySelectorAll: () => [],
  };
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the views read only the page's data and the splash, which it has not
  return document as unknown as Document;
}

/** The parts of the page that a test gives: the others are `unused`. */
export interface FakePage {
  document: Document;
  videos: FakeVideos;
  render: FakeRender;
  /** `requestAnimationFrame`. */
  frame?: ((callback: (time: number) => void) => void) | null | undefined;
  /** A URL of a blob. */
  blobUrl?: ((blob: Blob) => Promise<string>) | null | undefined;
}

/** The files of a site with no video. */
const FILES: FilesLike = {
  catalog: unused,
  listing: unused,
  listUrl: "https://host.example/site/site-0123abcd.json",
  media: unused,
  hosted: unused,
  saved: () => Promise.resolve({ videos: {}, mixFolder: "aula-mix/" }),
};

/** The bag of a page with no video and no voice, whose videos and paint worker are `given`'s. */
export function fakePageBag(given: FakePage): PageCapabilities {
  return Capabilities.create<PageIo>({
    runStorage: memoryStorage(),
    document: given.document,
    files: { files: () => FILES },
    settings: { getItem: () => null, setItem: () => undefined, removeItem: () => undefined },
    thread: {
      start: () => paintWorker(given.render),
      paint: new URL("https://host.example/site/assets/paint-worker.js"),
      voice: null,
    },
    http: unused,
    log: { out: () => undefined, write: () => undefined, err: () => undefined },
    assets: { wasm: () => new Promise(() => undefined), voice: null, cache: { caches: null, subtle: null } },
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
        answerVideos(pair.port1, given.videos);
        return pair;
      },
      frame: given.frame ?? unused,
      blobUrl: given.blobUrl ?? unused,
      holdWake: unused,
      copy: unused,
      reload: unused,
      events: null,
      webApp: null,
      card: null,
      mode: { ofHost: false, watch: unused },
      onServer: unused,
      onError: unused,
      userAgent: "test",
      player: "full",
    },
  });
}

/** A paragraph of a chapter with the fields `given`. */
export const paragraphTimes = (given: Partial<ParagraphTimes>): ParagraphTimes => ({
  text: "",
  still: 0,
  window: [0, 0],
  alt: "",
  embed: false,
  textFrame: 0,
  ...given,
});
