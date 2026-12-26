// The stills of the article (#1265): one picture of each paragraph, below its text. The paint worker loads the
// scene of a chapter and paints them (saved/host.ts, render/still.ts). The page asks for no still two times: the pictures of each chapter are kept for the life of the page.
//
// The article asks for each still in the order of the page, and each chapter is asked for one time:
// the first stills show when the scene of their chapter is loaded, before the chapters after them.
//
// The thumbnails of the lists of the site take the same path: the worker paints a bitmap that moves to the page,
// with no PNG to make and decode, for the box's canvas. A box asks when it comes near the
// view, with its size in the pixels of the screen, so the browser does not scale the bitmap; it asks again when that size
// changes. The worker makes them in their order, `THUMBNAILS_IN_FLIGHT` at a time. A box that leaves before its turn
// leaves the queue. The worker keeps the scene of each one; the page has its bitmap only while its box is near the view:
// a box that comes back asks again.

import type { Capabilities } from "@beff/diy";
import { once } from "aula-engine";

import type { StillSize } from "./render/still.ts";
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
  /** The thumbnail of the video `name`, of `size` pixels: a bitmap of its own. */
  thumbnail(name: string, size: StillSize): ThumbnailAsk;
}

/** The stills of the articles, made on their first use. A picture is a URL of a blob for an `img` (`page.blobUrl`), once it is
 * decoded: an `img` with it paints the picture at once, and never its alt text first. */
export function getStillsMemoized(capabilities: StillsCapabilities): Stills {
  return once(capabilities, "stills", () => articleStills(capabilities));
}

/** The pictures of chapter `chapter` of the video `name`, painted one time. */
function getStillsChapterMemoized(
  capabilities: StillsCapabilities,
  name: string,
  chapter: number,
): Promise<StillImage[]> {
  return once(capabilities, `stills-chapter:${String(chapter)}/${name}`, async () => {
    const stills = await getVideosMemoized(capabilities).stills(name, chapter);
    return Promise.all(
      stills.map(async ({ picture, alt }) => ({ src: await capabilities.page.blobUrl(picture), alt })),
    );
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
    async () => (await getStillsChapterMemoized(capabilities, name, chapter))[paragraph],
  );
}

function articleStills(capabilities: StillsCapabilities): Stills {
  return {
    thumbnail: thumbnailQueue(capabilities),
    still: (name, chapter, paragraph) => getStillMemoized(capabilities, name, chapter, paragraph),
  };
}

/** The thumbnails that load and paint at one time: enough for the thumbnails of a screen, and few enough that the scene
 * of a box that leaves the view before its turn is not loaded. */
const THUMBNAILS_IN_FLIGHT = 8;

/** The thumbnails, in the order of the asks, `THUMBNAILS_IN_FLIGHT` at a time. Each ask has its own bitmap, closed when
 * its box leaves the view. */
function thumbnailQueue(capabilities: StillsCapabilities): Stills["thumbnail"] {
  /** The asks that wait for their turn. */
  const queue: (() => Promise<void>)[] = [];
  let inFlight = 0;
  const next = (): void => {
    if (inFlight >= THUMBNAILS_IN_FLIGHT) return;
    const start = queue.shift();
    if (start == null) return;
    inFlight++;
    void start().then(() => {
      inFlight--;
      next();
    });
  };
  return (name, size) => {
    const { promise: image, resolve } = Promise.withResolvers<ImageBitmap>();
    const start = async (): Promise<void> => {
      resolve(await getVideosMemoized(capabilities).thumbnail(name, size));
    };
    queue.push(start);
    next();
    let left = false;
    return {
      image,
      leave: () => {
        if (left) return;
        left = true;
        // The bitmap goes with the box: now, or when it is painted.
        void image.then((painted) => {
          painted.close();
        });
        const at = queue.indexOf(start);
        if (at >= 0) queue.splice(at, 1);
      },
    };
  };
}
