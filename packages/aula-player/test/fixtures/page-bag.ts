// The bag of the page for the tests of its views (the stills, the slides, the whole page): only
// I/O, all of it fake. The ports of the page (`page.channel`) give each message to the other port
// at once, and the videos' end of each port answers the questions of the views about the
// stills and the slides. The paint worker (`thread.start`) answers each call of the render tasks. So the
// views run on their real client of the videos and their real calls.

import { Capabilities } from "@beff/diy";
import { memoryStorage } from "aula-engine";
import type { ParagraphTimes } from "aula-contract";

import type { FilesLike, PageCapabilities, PageIo } from "../../src/capabilities.ts";
import { pageRenderer, type RenderLike } from "../../src/render/client.ts";
import type { Prepared, ToRender, ToSlide } from "../../src/render/protocol.ts";
import type { ChapterSlidesMeta, FromVideos, ParagraphStill, ToVideos } from "../../src/saved/protocol.ts";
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
  still(name: string, chapter: number, paragraph: number): Promise<ParagraphStill>;
  slides(name: string, chapter: number, key: string): Promise<ChapterSlidesMeta>;
}

/** The answers of the fake paint worker to the calls of the page. */
interface FakeRender {
  slide(message: ToSlide): Promise<void>;
  /** The render task; none: it answers each message with nothing. */
  take?: ((message: ToRender) => Promise<Prepared | null | undefined>) | null | undefined;
}

/** The videos' end of a port of the page: it answers the stills and the
 * slides that the page asks for. */
function answerVideos(port: MessagePort, videos: FakeVideos): void {
  const post = (message: FromVideos): void => {
    port.postMessage(message, []);
  };
  port.addEventListener("message", (event: MessageEvent<ToVideos>) => {
    const message = event.data;
    if (message.kind === "still")
      void videos.still(message.name, message.chapter, message.paragraph).then((still) => {
        post({ kind: "stilled", id: message.id, still });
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
  if (name === "slide") return render.slide(arg as ToSlide);
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- as above
  return name === "take" && render.take != null ? render.take(arg as ToRender) : Promise.resolve(undefined);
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
      reply({ kind: "ready" });
    },
    terminate: () => undefined,
  };
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the page uses only these members of a Worker
  return worker as unknown as Worker;
}

/** A document with no splash. */
export function emptyDocument(): Document {
  const document = { getElementById: () => null, querySelectorAll: () => [] };
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the views read only the splash, which it has not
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
export const FILES: FilesLike = {
  start: { language: "en", root: null, videos: new Map(), live: null },
  listing: unused,
  video: unused,
  clip: unused,
  stems: null,
};

/** The bag of a page with no video and no voice, whose videos and paint worker are `given`'s. */
export function fakePageBag(given: FakePage): PageCapabilities {
  return Capabilities.create<PageIo>({
    runStorage: memoryStorage(),
    clock: { now: unused, wall: unused, after: () => ({ [Symbol.dispose]: () => undefined }) },
    document: given.document,
    files: { files: () => FILES },
    settings: { getItem: () => null, setItem: () => undefined, removeItem: () => undefined },
    thread: {
      start: () => paintWorker(given.render),
      paint: new URL("https://host.example/site/assets/paint-worker.js"),
      bitmap: new URL("https://host.example/site/assets/bitmap-worker.js"),
      voice: null,
    },
    http: unused,
    assets: { wasm: () => new Promise(() => undefined), voice: null, cache: { caches: null, subtle: null } },
    audio: {
      resume: unused,
      failed: new Promise(() => undefined),
      close: unused,
      changed: unused,
      check: unused,
      now: unused,
      heard: unused,
      running: unused,
      send: unused,
      listen: unused,
      volume: unused,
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
      fullVideo: null,
      mode: { ofHost: false, watch: unused },
      onServer: unused,
      onError: unused,
      userAgent: "test",
      player: "full",
    },
  });
}

/** The render client of a page whose paint worker answers the render task with `take`. */
export const fakeRenderer = (take: (message: ToRender) => Promise<Prepared | null | undefined>): RenderLike =>
  pageRenderer(
    fakePageBag({
      document: emptyDocument(),
      videos: { still: unused, slides: unused },
      render: { slide: unused, take },
    }),
  );

/** A paragraph of a chapter with the fields `given`. */
export const paragraphTimes = (given: Partial<ParagraphTimes>): ParagraphTimes => ({
  text: "",
  stillSeconds: 0,
  windowSeconds: [0, 0],
  alt: "",
  embed: false,
  textSeconds: 0,
  ...given,
});
