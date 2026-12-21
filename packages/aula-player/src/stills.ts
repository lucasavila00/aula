// The stills of the article (#1265): one picture of each paragraph, below its text. The build draws
// a chapter on the estimated clock of its script and gives its scene and the frame of each
// paragraph's still (build/host.ts); the render task paints them (render/still.ts). So the page has
// one engine and one sampler, and paints no still two times: the pictures of each chapter are kept
// for the life of the page, until the files of the site change (`aula dev`).
//
// The article asks for each still in the order of the page, and each chapter is asked for one time:
// the first stills show when their chapter is drawn, before the chapters after them.
//
// The thumbnails of the lists of the site take the same path: the build draws the one
// frame of a video's thumbnail, and the render task paints it: a bitmap that moves to the page,
// with no PNG to make and decode, for the box's canvas. A box asks when it comes near the
// view, and the asks go to the build in their order, `THUMBNAILS_IN_FLIGHT` at a time: the build
// fetches their modules at the same time (while the engine loads, for the first ones) and draws
// them one after the other on its one engine, while the render task paints the scenes that came
// back. A box that leaves before its turn leaves the queue. The scene of each is kept until the
// files change; its bitmap only while its box is near the view: a box that comes back paints again.

import { createStore, type Readable } from "@tanstack/store";

import type { Capabilities } from "@beff/diy";
import { Lazy, once, type RunStorageCapability } from "aula-engine";
import type { ClockCapability, HttpCapability, LogCapability } from "aula-engine/capability";

import { getBuildClientMemoized } from "./build/page-build.ts";
import type { Thumbnailed } from "./build/protocol.ts";
import type {
  DocumentCapability,
  FilesCapability,
  PageAssetsCapability,
  PageCapability,
  PageNarratorCapability,
  SettingsCapability,
  ThreadCapability,
} from "./capabilities.ts";
import { paintStills, paintThumbnail } from "./render/client.ts";

/** What the stills use: the build of the videos and the render worker. */
type StillsCapabilities = Capabilities<
  | ClockCapability
  | DocumentCapability
  | FilesCapability
  | HttpCapability
  | LogCapability
  | PageAssetsCapability
  | PageCapability
  | PageNarratorCapability
  | RunStorageCapability
  | SettingsCapability
  | ThreadCapability
>;

/** The still of a paragraph: the URL of its picture, and its alt text (the notes of its `show`
 * items, or empty). */
interface StillImage {
  src: string;
  alt: string;
}

/** A painted thumbnail: its bitmap, or the message of its error. */
export type ThumbnailImage = { picture: ImageBitmap; problem?: undefined } | { picture?: undefined; problem: string };

/** An ask for a thumbnail: its picture, once it is painted, and `leave` for a box that leaves the
 * view: it closes the bitmap (a box that comes back asks again), or the picture may never come. */
export interface ThumbnailAsk {
  image: Promise<ThumbnailImage>;
  leave(): void;
}

/** The stills of the articles of the site. */
export interface Stills {
  /** The number of the files: it grows at each change of the files of the site. */
  revision: Readable<number>;
  /** The still of paragraph `paragraph` of chapter `chapter` (0: the first after the title card)
   * of the video `name`, with the files as they are now; null when the chapter is not drawn. The
   * same request gives the same promise, until the files change. */
  still(name: string, chapter: number, paragraph: number): Promise<StillImage | null | undefined>;
  /** The thumbnail of the video `name` with the files of `revision`: a bitmap of its own, from
   * one scene for the same request, until the files change. */
  thumbnail(name: string, revision: number): ThumbnailAsk;
  /** The files changed: the kept stills go, and `revision` grows. */
  forget(): void;
}

/** The stills of the articles, made on their first use: the build draws them, and the
 * render task paints them. A picture is a URL of a blob for an `img` (`page.blobUrl`), once it is
 * decoded: an `img` with it paints the picture at once, and never its alt text first. */
export function getStillsMemoized(capabilities: StillsCapabilities): Stills {
  return once(capabilities, "stills", () => articleStills(capabilities));
}

function articleStills(capabilities: StillsCapabilities): Stills {
  const revision = createStore(0);
  /** The stills of the files as they are now, by video and chapter, and by paragraph: a change
   * of the files makes new ones (a lazy does not forget), and the close of the ones before drops
   * the URLs of their pictures. */
  const kept = () => {
    const lazies = Lazy.scope();
    // A key is `<chapter>/<name>` or `<chapter>/<paragraph>/<name>`: the name is last, so it may
    // have a `/`.
    const chapters = lazies.keyed(async (key: string) => {
      const [chapter = "", ...name] = key.split("/");
      const found = await getBuildClientMemoized(capabilities).stills(name.join("/"), Number(chapter));
      const blobs = found == null ? [] : await paintStills(capabilities, found.scene, found.frames);
      const urls = await Promise.all(blobs.map((blob) => capabilities.page.blobUrl(blob)));
      return {
        images: found == null ? null : urls.map((src, at) => ({ src, alt: found.alts[at] ?? "" })),
        [Symbol.dispose]: () => {
          for (const url of urls) capabilities.page.dropUrl(url);
        },
      };
    });
    const paragraphs = lazies.keyed(async (key: string) => {
      const [chapter = "", paragraph = "", ...name] = key.split("/");
      return (await chapters(`${chapter}/${name.join("/")}`)).images?.[Number(paragraph)];
    });
    return { lazies, paragraphs };
  };
  let now = kept();
  const thumbnails = thumbnailQueue(capabilities);
  return {
    revision,
    thumbnail: (name, at) => thumbnails.ask(name, at),
    still: (name, chapter, paragraph) => now.paragraphs(`${String(chapter)}/${String(paragraph)}/${name}`),
    forget: () => {
      const before = now;
      now = kept();
      thumbnails.forget();
      revision.setState((count) => count + 1);
      void before.lazies[Symbol.asyncDispose]();
    },
  };
}

/** One thumbnail of the queue: its scene, the boxes that wait for it, and its state. */
interface Pending {
  name: string;
  scene: Promise<Thumbnailed>;
  resolve: (scene: Thumbnailed) => void;
  waiters: number;
  drawing: boolean;
}

/** The asks for thumbnails that are at the build at one time: enough for the thumbnails of a
 * screen, so their modules download together, and few enough that a box that leaves the view
 * before its turn is not built. */
const THUMBNAILS_IN_FLIGHT = 8;

/** The thumbnails, asked of the build in the order of the asks, `THUMBNAILS_IN_FLIGHT` at a time.
 * The scenes are kept by revision and video; the bitmaps are not: each ask has its own, painted
 * when the scene comes back and closed when its box leaves the view. */
function thumbnailQueue(capabilities: StillsCapabilities): {
  ask(name: string, at: number): ThumbnailAsk;
  forget(): void;
} {
  const kept = new Map<string, Pending>();
  const queue: string[] = [];
  let inFlight = 0;
  /** The picture of the scene `found`, or the message of its error. */
  const paint = async (found: Thumbnailed): Promise<ThumbnailImage> => {
    if (found.scene == null) return { problem: found.problem ?? "the thumbnail has an error" };
    // A copy: the render task takes the bytes it is given, and the kept scene paints again when
    // its box comes back.
    return { picture: await paintThumbnail(capabilities, found.scene.slice()) };
  };
  const next = (): void => {
    if (inFlight >= THUMBNAILS_IN_FLIGHT) return;
    const key = queue.shift();
    const pending = key == null ? undefined : kept.get(key);
    if (key == null || pending == null) return;
    inFlight++;
    pending.drawing = true;
    // The thumbnail of a video comes from the entry file of the bundle (ADR 16): no chapter loads.
    const built = getBuildClientMemoized(capabilities).thumbnail(pending.name);
    void built.finally(() => {
      inFlight--;
      next();
    });
    void built.then(pending.resolve);
    next();
  };
  return {
    ask: (name, at) => {
      const key = JSON.stringify([at, name]);
      let pending = kept.get(key);
      if (pending == null) {
        const { promise, resolve } = Promise.withResolvers<Thumbnailed>();
        pending = { name, scene: promise, resolve, waiters: 0, drawing: false };
        kept.set(key, pending);
        queue.push(key);
      }
      const asked = pending;
      asked.waiters++;
      next();
      let left = false;
      const image = asked.scene.then(paint);
      return {
        image,
        leave: () => {
          if (left) return;
          left = true;
          // The bitmap goes with the box: now, or when it is painted.
          void image.then((painted) => {
            painted.picture?.close();
          });
          asked.waiters--;
          if (asked.waiters > 0 || asked.drawing || kept.get(key) !== asked) return;
          queue.splice(queue.indexOf(key), 1);
          kept.delete(key);
        },
      };
    },
    forget: () => {
      kept.clear();
      queue.length = 0;
    },
  };
}
