// The stills of the article (#1265): one picture of each paragraph, below its text. The build draws
// a chapter on the estimated clock of its script and gives its scene and the frame of each
// paragraph's still (build/host.ts); the render task paints them (render/still.ts). So the page has
// one engine and one sampler, and paints no still two times: the pictures of each chapter are kept
// for the life of the page, until the files of the site change (`aula web`).
//
// The article asks for each still in the order of the page, and each chapter is asked for one time:
// the first stills show when their chapter is drawn, before the chapters after them.

import { createStore, type Readable } from "@tanstack/store";

import type { ChapterStills } from "./build/protocol.ts";

/** The still of a paragraph: the URL of its picture, and its alt text (the notes of its `show`
 * items, or empty). */
interface StillImage {
  src: string;
  alt: string;
}

/** What the stills need of the app: the build, the render task, and URLs of blobs. */
export interface StillsEnv {
  /** The stills of chapter `chapter` of the video `name` (build/client.ts). */
  ask(name: string, chapter: number): Promise<ChapterStills | null | undefined>;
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
  return {
    revision,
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
      const found = images.then((all) => all?.[paragraph] ?? null);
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
      revision.setState((now) => now + 1);
    },
  };
}
