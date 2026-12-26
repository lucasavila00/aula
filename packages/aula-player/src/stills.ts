// The stills of the article (#1265): one picture of each paragraph, below its text. The videos (saved/host.ts) give the
// scene of a chapter and the frame of each paragraph's still, and the render task paints them (render/still.ts). The page
// paints no still two times: the pictures of each chapter are kept for the life of the page.
//
// The article asks for each still in the order of the page, and each chapter is asked for one time:
// the first stills show when the scene of their chapter is loaded, before the chapters after them.
//
// The thumbnails of the lists of the site take the same path: the render task paints a bitmap that moves to the page,
// with no PNG to make and decode, for the box's canvas. A box asks when it comes near the
// view, and the worker loads the scenes in their order, `THUMBNAILS_IN_FLIGHT` at a time. A box that leaves before its turn leaves the queue. The scene of each is kept until the
// files change; its bitmap only while its box is near the view: a box that comes back paints again.

import type { Capabilities } from "@beff/diy";
import { copyScene, once, type SceneFile } from "aula-engine";

import { paintStills, paintThumbnail } from "./render/client.ts";
import { getVideosMemoized, type VideosIo } from "./saved/page-videos.ts";

/** What the stills use: the videos of the page. */
type StillsCapabilities = Capabilities<VideosIo>;

/** The still of a paragraph: the URL of its picture, and its alt text (the notes of its `show`
 * items, or empty). */
interface StillImage {
  src: string;
  alt: string;
}

/** An ask for a thumbnail: its picture, once it is painted, and `leave` for a box that leaves the
 * view: it closes the bitmap (a box that comes back asks again), or the picture may never come. */
export interface ThumbnailAsk {
  image: Promise<ImageBitmap>;
  leave(): void;
}

/** The stills of the articles of the site. */
export interface Stills {
  /** The still of paragraph `paragraph` of chapter `chapter` (0: the first after the title card)
   * of the video `name`; null when the chapter has none. The same request gives the same
   * promise. */
  still(name: string, chapter: number, paragraph: number): Promise<StillImage | null | undefined>;
  /** The thumbnail of the video `name`: a bitmap of its own, from one scene for the same
   * request. */
  thumbnail(name: string): ThumbnailAsk;
}

/** The stills of the articles, made on their first use. A picture is a URL of a blob for an `img` (`page.blobUrl`), once it is
 * decoded: an `img` with it paints the picture at once, and never its alt text first. */
export function getStillsMemoized(capabilities: StillsCapabilities): Stills {
  return once(capabilities, "stills", () => articleStills(capabilities));
}

/** The pictures of chapter `chapter` of the video `name`, painted one time; null when the
 * chapter has no paragraph. */
function getStillsChapterMemoized(
  capabilities: StillsCapabilities,
  name: string,
  chapter: number,
): Promise<StillImage[] | null | undefined> {
  return once(capabilities, `stills-chapter:${String(chapter)}/${name}`, async () => {
    const found = await getVideosMemoized(capabilities).stills(name, chapter);
    if (found == null) return null;
    const { scene, paragraphs } = found;
    const frames = paragraphs.map(({ still }) => still);
    const blobs = await paintStills(capabilities, scene, frames);
    const urls = await Promise.all(blobs.map((blob) => capabilities.page.blobUrl(blob)));
    return urls.map((src, at) => ({ src, alt: paragraphs[at]?.alt ?? "" }));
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
  scene: Promise<SceneFile>;
  resolve: (scene: SceneFile) => void;
  waiters: number;
  loading: boolean;
}

/** The scenes of thumbnails that load at one time: enough for the thumbnails of a
 * screen, and few enough that the scene of a box that leaves the view before its turn is not loaded. */
const THUMBNAILS_IN_FLIGHT = 8;

/** The thumbnails, in the order of the asks, `THUMBNAILS_IN_FLIGHT` at a time.
 * The scenes are kept by video; the bitmaps are not: each ask has its own, painted
 * when the scene comes back and closed when its box leaves the view. */
function thumbnailQueue(capabilities: StillsCapabilities): (name: string) => ThumbnailAsk {
  const kept = new Map<string, Pending>();
  const queue: string[] = [];
  let inFlight = 0;
  // A copy: the render task takes the bytes it is given, and the kept scene paints again when its box comes back.
  const paint = (scene: SceneFile): Promise<ImageBitmap> => paintThumbnail(capabilities, copyScene(scene));
  const next = (): void => {
    if (inFlight >= THUMBNAILS_IN_FLIGHT) return;
    const name = queue.shift();
    const pending = name == null ? undefined : kept.get(name);
    if (name == null || pending == null) return;
    inFlight++;
    pending.loading = true;
    void getVideosMemoized(capabilities)
      .thumbnail(name)
      .then((scene) => {
        pending.resolve(scene);
        inFlight--;
        next();
      });
    next();
  };
  return (name) => {
    let pending = kept.get(name);
    if (pending == null) {
      const { promise, resolve } = Promise.withResolvers<SceneFile>();
      pending = { scene: promise, resolve, waiters: 0, loading: false };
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
          painted.close();
        });
        asked.waiters--;
        if (asked.waiters > 0 || asked.loading || kept.get(name) !== asked) return;
        queue.splice(queue.indexOf(name), 1);
        kept.delete(name);
      },
    };
  };
}
