// The slides of a video (#1262): the slides page asks for one chapter at a time (what it shows
// of it: build/protocol.ts), and the render task paints the current slide, live, on the page's
// canvas (render/render-task.ts). The chapter's scene bytes go from the build worker straight
// to the render worker (#1324); the page carries none of them. Nothing is painted or kept for
// slides the viewer has not reached: a chapter is asked for once, when navigation needs a
// chapter first (or ahead of time, when the page asks for the chapter before and after one settled),
// and kept until the files change, as the stills of the article are.

import { createStore, type Readable } from "@tanstack/store";

import { type ChapterSlidesMeta, slideChapterKey } from "./build/protocol.ts";
import type { ToSlide } from "./render/protocol.ts";

/** What the slides need of the app: the build and the slide task of the render worker. */
export interface SlidesEnv {
  /** What the slides page shows of timeline chapter `chapter` of the video `name`, under
   * `key` in the render worker (build/client.ts). */
  ask(name: string, chapter: number, key: string): Promise<ChapterSlidesMeta | null | undefined>;
  /** Gives `message` to the slide task (render/protocol.ts): it paints the slide frame and
   * says which frame it painted. */
  paint(message: ToSlide): Promise<{ frame: number }>;
  /** The next animation frame (`requestAnimationFrame`): its time, in milliseconds. A move
   * between slides is timed by it (#1350). */
  frame(): Promise<number>;
}

/** The slides of the videos of the site. */
export interface Slides {
  /** The number of the files: it grows at each change of the files of the site. */
  revision: Readable<number>;
  /** What the page shows of timeline chapter `chapter` (0: the title card) of the video
   * `name`, with the files of `revision`: the same request gives the same promise, until the
   * files change. */
  chapter(name: string, chapter: number, revision: number): Promise<ChapterSlidesMeta | null | undefined>;
  /** Paints one slide frame on the slides canvas, live. */
  show(message: ToSlide): Promise<{ frame: number }>;
  /** The next animation frame: its time, in milliseconds (#1350). */
  frame(): Promise<number>;
  /** The files changed: the kept chapters go, and `revision` grows. */
  forget(): void;
}

export function videoSlides(env: SlidesEnv): Slides {
  const revision = createStore(0);
  const chapters = new Map<string, Promise<ChapterSlidesMeta | null | undefined>>();
  return {
    revision,
    chapter: (name, chapter, at) => {
      const key = slideChapterKey(at, name, chapter);
      let found = chapters.get(key);
      if (found == null) {
        found = env.ask(name, chapter, key);
        chapters.set(key, found);
      }
      return found;
    },
    show: (message) => env.paint(message),
    frame: () => env.frame(),
    forget: () => {
      chapters.clear();
      revision.setState((now) => now + 1);
      // The render worker drops the kept chapter bytes with them (#1324).
      // oxlint-disable-next-line aula/no-catch, aula/no-swallow -- dropping kept bytes on a files change is housekeeping; a dead render worker stops the app by itself
      void env.paint({ kind: "forget" }).catch(() => undefined);
    },
  };
}
