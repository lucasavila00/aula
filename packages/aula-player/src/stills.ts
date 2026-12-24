// The stills of the article (#1265): one picture of each paragraph, below its text. The build draws
// a chapter on the estimated clock of its script and gives its scene and the frame of each
// paragraph's still (build/host.ts); the render task paints them (render/still.ts). So the page has
// one engine and one sampler, and paints no still two times: the pictures of each chapter are kept
// for the life of the page.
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

import type { Capabilities } from "@beff/diy";
import { once, type RunStorageCapability, copyScene } from "aula-engine";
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
  /** The still of paragraph `paragraph` of chapter `chapter` (0: the first after the title card)
   * of the video `name`; null when the chapter is not drawn. The same request gives the same
   * promise. */
  still(name: string, chapter: number, paragraph: number): Promise<StillImage | null | undefined>;
  /** The thumbnail of the video `name`: a bitmap of its own, from one scene for the same
   * request. */
  thumbnail(name: string): ThumbnailAsk;
}

/** The stills of the articles, made on their first use: the build draws them, and the
 * render task paints them. A picture is a URL of a blob for an `img` (`page.blobUrl`), once it is
 * decoded: an `img` with it paints the picture at once, and never its alt text first. */
export function getStillsMemoized(capabilities: StillsCapabilities): Stills {
  return once(capabilities, "stills", () => articleStills(capabilities));
}

/** The pictures of chapter `chapter` of the video `name`, drawn and painted one time; null when the
 * chapter is not drawn. */
function getStillsChapterMemoized(
  capabilities: StillsCapabilities,
  name: string,
  chapter: number,
): Promise<StillImage[] | null | undefined> {
  return once(capabilities, `stills-chapter:${String(chapter)}/${name}`, async () => {
    const found = await getBuildClientMemoized(capabilities).stills(name, chapter);
    if (found == null) return null;
    const blobs = await paintStills(capabilities, found.scene, found.frames);
    const urls = await Promise.all(blobs.map((blob) => capabilities.page.blobUrl(blob)));
    return urls.map((src, at) => ({ src, alt: found.alts[at] ?? "" }));
  });
}

/** The still of paragraph `paragraph` of a chapter (`getStillsChapterMemoized`): the same request
 * gives the same promise. */
function getStillMemoized(
  capabilities: StillsCapabilities,
  name: string,
  chapter: number,
  paragraph: number,
): Promise<StillImage | null | undefined> {
  return once(
    capabilities,
    `still:${String(chapter)}/${String(paragraph)}/${name}`,
    async () => (await getStillsChapterMemoized(capabilities, name, chapter))?.[paragraph],
  );
}

function articleStills(capabilities: StillsCapabilities): Stills {
  return {
    thumbnail: thumbnailQueue(capabilities),
    still: (name, chapter, paragraph) => getStillMemoized(capabilities, name, chapter, paragraph),
  };
}

/** One thumbnail of the queue: its scene, the boxes that wait for it, and its state. */
interface Pending {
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
 * The scenes are kept by video; the bitmaps are not: each ask has its own, painted
 * when the scene comes back and closed when its box leaves the view. */
function thumbnailQueue(capabilities: StillsCapabilities): (name: string) => ThumbnailAsk {
  const kept = new Map<string, Pending>();
  const queue: string[] = [];
  let inFlight = 0;
  /** The picture of the scene `found`, or the message of its error. */
  const paint = async (found: Thumbnailed): Promise<ThumbnailImage> => {
    if (found.scene == null) return { problem: found.problem ?? "the thumbnail has an error" };
    // A copy: the render task takes the bytes it is given, and the kept scene paints again when
    // its box comes back.
    return { picture: await paintThumbnail(capabilities, copyScene(found.scene)) };
  };
  const next = (): void => {
    if (inFlight >= THUMBNAILS_IN_FLIGHT) return;
    const name = queue.shift();
    const pending = name == null ? undefined : kept.get(name);
    if (name == null || pending == null) return;
    inFlight++;
    pending.drawing = true;
    // The thumbnail of a video comes from the entry file of the bundle (ADR 16): no chapter loads.
    const built = getBuildClientMemoized(capabilities).thumbnail(name);
    void built.finally(() => {
      inFlight--;
      next();
    });
    void built.then(pending.resolve);
    next();
  };
  return (name) => {
    let pending = kept.get(name);
    if (pending == null) {
      const { promise, resolve } = Promise.withResolvers<Thumbnailed>();
      pending = { scene: promise, resolve, waiters: 0, drawing: false };
      kept.set(name, pending);
      queue.push(name);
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
        if (asked.waiters > 0 || asked.drawing || kept.get(name) !== asked) return;
        queue.splice(queue.indexOf(name), 1);
        kept.delete(name);
      },
    };
  };
}
