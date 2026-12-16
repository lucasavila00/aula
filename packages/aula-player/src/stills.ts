// The stills of the article (#1265): one picture of each paragraph, below its text. The build draws
// a chapter on the estimated clock of its script and gives its scene and the frame of each
// paragraph's still (build/host.ts); the render task paints them (render/still.ts). So the page has
// one engine and one sampler, and paints no still two times: the pictures of each chapter are kept
// for the life of the page, until the files of the site change (`aula web`).
//
// The article asks for each still in the order of the page, and each chapter is asked for one time:
// the first stills show when their chapter is drawn, before the chapters after them.
//
// The thumbnails of the lists of the site take the same path: the build draws the one
// frame of a video's thumbnail, and the render task paints it. A box asks when it comes near the
// view; the build draws one thumbnail at a time, in the order of the asks, and a box that leaves
// before its turn leaves the queue. The build of the next one starts when the scene of the one
// before it comes back, while the render task paints that scene: two thumbnails are in flight,
// with one engine. Each is kept in RAM until the files change.

import { createStore, type Readable } from "@tanstack/store";

import type { ChapterStills, Thumbnailed } from "./build/protocol.ts";

/** The still of a paragraph: the URL of its picture, and its alt text (the notes of its `show`
 * items, or empty). */
interface StillImage {
  src: string;
  alt: string;
}

/** A painted thumbnail: the URL of its picture, or the message of its error. */
export type ThumbnailImage = { src: string; problem?: undefined } | { src?: undefined; problem: string };

/** An ask for a thumbnail: its picture, once it is painted, and `leave` for a box that leaves the
 * view first (its picture then may never come). */
export interface ThumbnailAsk {
  image: Promise<ThumbnailImage>;
  leave(): void;
}

/** What the stills need of the app: the build, the render task, and URLs of blobs. */
export interface StillsEnv {
  /** The stills of chapter `chapter` of the video `name` (build/client.ts). */
  ask(name: string, chapter: number): Promise<ChapterStills | null | undefined>;
  /** The scene of the thumbnail of the video `name` (build/client.ts). */
  thumbnail(name: string): Promise<Thumbnailed>;
  /** The PNG of each frame of `frames` of `scene` (render-task.ts). */
  paint(scene: Uint8Array<ArrayBuffer>, frames: number[]): Promise<Blob[]>;
  /** A URL of `blob` for an `img`, until it is dropped, once its picture is decoded: an `img`
   * with it paints the picture at once, and never its alt text first. */
  url(blob: Blob): Promise<string>;
  drop(url: string): void;
}

/** The stills of the articles of the site. */
export interface Stills {
  /** The number of the files: it grows at each change of the files of the site. */
  revision: Readable<number>;
  /** The still of paragraph `paragraph` of chapter `chapter` (0: the first after the title card)
   * of the video `name`, with the files of `revision`; null when the chapter is not drawn. The
   * same request gives the same promise, until the files change. */
  still(name: string, chapter: number, paragraph: number, revision: number): Promise<StillImage | null | undefined>;
  /** The thumbnail of the video `name` with the files of `revision`. The same request gives the
   * same picture, until the files change. */
  thumbnail(name: string, revision: number): ThumbnailAsk;
  /** The files changed: the kept stills go, and `revision` grows. */
  forget(): void;
}

export function articleStills(env: StillsEnv): Stills {
  const revision = createStore(0);
  /** The stills of each chapter, and the still of each paragraph, by revision, video and chapter. */
  const chapters = new Map<string, Promise<StillImage[] | null | undefined>>();
  const paragraphs = new Map<string, Promise<StillImage | null | undefined>>();
  const chapterOf = async (name: string, chapter: number): Promise<StillImage[] | null | undefined> => {
    const found = await env.ask(name, chapter);
    if (found == null) return null;
    const blobs = await env.paint(found.scene, found.frames);
    const urls = await Promise.all(blobs.map((blob) => env.url(blob)));
    return urls.map((src, at) => ({ src, alt: found.alts[at] ?? "" }));
  };
  const thumbnails = thumbnailQueue(env);
  return {
    revision,
    thumbnail: (name, at) => thumbnails.ask(name, at),
    still: (name, chapter, paragraph, at) => {
      const key = JSON.stringify([at, name, chapter, paragraph]);
      const kept = paragraphs.get(key);
      if (kept != null) return kept;
      const of = JSON.stringify([at, name, chapter]);
      let images = chapters.get(of);
      if (images == null) {
        images = chapterOf(name, chapter);
        chapters.set(of, images);
      }
      const found = images.then((all) => all?.[paragraph]);
      paragraphs.set(key, found);
      return found;
    },
    forget: () => {
      for (const images of chapters.values())
        void images.then((all) => {
          for (const image of all ?? []) env.drop(image.src);
        });
      chapters.clear();
      paragraphs.clear();
      thumbnails.forget();
      revision.setState((now) => now + 1);
    },
  };
}

/** One thumbnail of the queue: its picture, the boxes that wait for it, and its state. */
interface Pending {
  name: string;
  image: Promise<ThumbnailImage>;
  resolve: (image: ThumbnailImage) => void;
  waiters: number;
  drawing: boolean;
}

/** The thumbnails, built one at a time in the order of the asks, and kept by revision and video.
 * The build of the next one starts when the scene of the one before it comes back: the render task
 * paints that scene meanwhile. */
function thumbnailQueue(env: StillsEnv): { ask(name: string, at: number): ThumbnailAsk; forget(): void } {
  const kept = new Map<string, Pending>();
  const queue: string[] = [];
  let busy = false;
  /** The picture of the scene `found`, or the message of its error. */
  const paint = async (found: Thumbnailed): Promise<ThumbnailImage> => {
    if (found.scene == null) return { problem: found.problem ?? "the thumbnail has an error" };
    const [blob] = await env.paint(found.scene, [0]);
    if (blob == null) return { problem: "the thumbnail has no picture" };
    return { src: await env.url(blob) };
  };
  const next = (): void => {
    if (busy) return;
    const key = queue.shift();
    const pending = key == null ? undefined : kept.get(key);
    if (key == null || pending == null) return;
    busy = true;
    pending.drawing = true;
    // A thumbnail that the files changed under is dropped by `forget`, once it is painted.
    const built = env.thumbnail(pending.name);
    void built.finally(() => {
      busy = false;
      next();
    });
    void built.then(paint).then(pending.resolve);
  };
  return {
    ask: (name, at) => {
      const key = JSON.stringify([at, name]);
      let pending = kept.get(key);
      if (pending == null) {
        const { promise, resolve } = Promise.withResolvers<ThumbnailImage>();
        pending = { name, image: promise, resolve, waiters: 0, drawing: false };
        kept.set(key, pending);
        queue.push(key);
      }
      const asked = pending;
      asked.waiters++;
      next();
      let left = false;
      return {
        image: asked.image,
        leave: () => {
          if (left) return;
          left = true;
          asked.waiters--;
          if (asked.waiters > 0 || asked.drawing || kept.get(key) !== asked) return;
          queue.splice(queue.indexOf(key), 1);
          kept.delete(key);
        },
      };
    },
    forget: () => {
      for (const pending of kept.values())
        void pending.image.then((image) => {
          if (image.src != null) env.drop(image.src);
        });
      kept.clear();
      queue.length = 0;
    },
  };
}
