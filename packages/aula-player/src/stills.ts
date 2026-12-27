// The stills of the article (#1265): one picture of each paragraph, below its text. The paint worker loads the
// scene of a chapter and paints them (saved/host.ts, render/still.ts). The page asks for no still two times: each picture
// is kept for the life of the page.
//
// The article asks for one still at a time, and shows it as soon as it is painted (#3330): first the ones in the view, then
// the others, in the order of the page. So the first picture waits for no scene of a later chapter.

import { createStore, type Readable, type Store } from "@tanstack/store";

import type { Capabilities } from "@beff/diy";
import { once } from "aula-engine";

import { getVideosMemoized, type VideosIo } from "./saved/page-videos.ts";

/** What the stills use: the videos of the page. */
type StillsCapabilities = Capabilities<VideosIo>;

/** The still of a paragraph: the URL of its picture, and its alt text (the notes of its `show`
 * items, or empty). */
interface StillImage {
  src: string;
  alt: string;
}

/** The stills of the articles of the site. */
export interface Stills {
  /** The painted stills, by `stillKey`. */
  painted: Readable<ReadonlyMap<string, StillImage>>;
  /** Paints the stills of the article `article` of the video `name`, whose figures have a `data-chapter` (0: the
   * first after the title card) and a `data-paragraph`. It calls `ready` when each figure in the first view has its picture: at
   * once when none is there. The function that it returns stops it. */
  article(article: HTMLElement, name: string, ready: () => void): () => void;
}

/** The stills of the articles, made on their first use. A picture is a URL of a blob for an `img` (`page.blobUrl`), once it is
 * decoded: an `img` with it paints the picture at once, and never its alt text first. */
export function getStillsMemoized(capabilities: StillsCapabilities): Stills {
  return once(capabilities, "stills", () => articleStills(capabilities));
}

/** The key of the still of paragraph `paragraph` of chapter `chapter` of the video `name`. */
export const stillKey = (name: string, chapter: number, paragraph: number): string =>
  JSON.stringify([name, chapter, paragraph]);

function articleStills(capabilities: StillsCapabilities): Stills {
  const painted = createStore<ReadonlyMap<string, StillImage>>(new Map());
  return { painted, article: articlePainter(capabilities, painted) };
}

/** Paints the still of the figure `figure` of the video `name` one time, and puts it in `painted`. */
function getStillMemoized(
  capabilities: StillsCapabilities,
  painted: Store<ReadonlyMap<string, StillImage>>,
  name: string,
  figure: Element,
): Promise<void> {
  const chapter = Number(figure.getAttribute("data-chapter"));
  const paragraph = Number(figure.getAttribute("data-paragraph"));
  const key = stillKey(name, chapter, paragraph);
  return once(capabilities, `still:${key}`, async () => {
    const { picture, alt } = await getVideosMemoized(capabilities).still(name, chapter, paragraph);
    const src = await capabilities.page.blobUrl(picture);
    painted.setState((stills) => new Map(stills).set(key, { src, alt }));
  });
}

/** The painter of the stills of an article (`Stills.article`). */
const articlePainter =
  (capabilities: StillsCapabilities, painted: Store<ReadonlyMap<string, StillImage>>): Stills["article"] =>
  (article, name, ready) => {
    const view = article.ownerDocument.defaultView;
    /** The figures that have no picture, in the order of the page. */
    const left = new Set<Element>(article.querySelectorAll("figure"));
    if (view == null || left.size === 0) {
      ready();
      return () => undefined;
    }
    const inView = new Set<Element>();
    let stopped = false;
    const paint = async (): Promise<void> => {
      /** The figures in the first view that have no picture. */
      const first = new Set(inView);
      if (first.size === 0) ready();
      for (;;) {
        const figure = [...left].find((one) => inView.has(one)) ?? [...left][0];
        if (figure == null || stopped) return;
        await getStillMemoized(capabilities, painted, name, figure);
        left.delete(figure);
        if (first.delete(figure) && first.size === 0 && !stopped) ready();
      }
    };
    let started = false;
    const observer = new view.IntersectionObserver((entries) => {
      for (const { target, isIntersecting } of entries) {
        if (isIntersecting) inView.add(target);
        else inView.delete(target);
      }
      // The first call has each figure.
      if (!started) void paint();
      started = true;
    });
    for (const figure of left) observer.observe(figure);
    return () => {
      stopped = true;
      observer.disconnect();
    };
  };
