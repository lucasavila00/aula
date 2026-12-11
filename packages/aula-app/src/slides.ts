// The slides of a video (#1262): the slides page asks for one chapter at a time (its scene,
// its slides' frames and its paragraphs' text scenes, from the build: build/protocol.ts),
// and the render task paints the current slide, live, on the page's canvas
// (render/render-task.ts). Nothing is painted or kept for slides the viewer has not reached:
// a chapter is asked for once, when navigation first needs it, and kept until the files
// change, as the stills of the article are.

import { createStore, type Readable } from "@tanstack/store";

import type { ChapterSlides } from "./build/protocol.ts";
import type { ToSlide } from "./render/protocol.ts";

/** What the slides need of the app: the build and the slide task of the render worker. */
export interface SlidesEnv {
  /** The slides of timeline chapter `chapter` of the video `name` (build/client.ts). */
  ask(name: string, chapter: number): Promise<ChapterSlides | null>;
  /** Gives `message` to the slide task (render/protocol.ts): it paints the slide frame and
   * says which frame it painted. */
  paint(message: ToSlide): Promise<{ frame: number }>;
}

/** The slides of the videos of the site. */
export interface Slides {
  /** The number of the files: it grows at each change of the files of the site. */
  revision: Readable<number>;
  /** The slides of timeline chapter `chapter` (0: the title card) of the video `name`, with
   * the files of `revision`: the same request gives the same promise, until the files
   * change. */
  chapter(name: string, chapter: number, revision: number): Promise<ChapterSlides | null>;
  /** Paints one slide frame on the slides canvas, live. */
  show(message: ToSlide): Promise<{ frame: number }>;
  /** The files changed: the kept chapters go, and `revision` grows. */
  forget(): void;
}

export function videoSlides(env: SlidesEnv): Slides {
  const revision = createStore(0);
  const chapters = new Map<string, Promise<ChapterSlides | null>>();
  return {
    revision,
    chapter: (name, chapter, at) => {
      const key = JSON.stringify([at, name, chapter]);
      let found = chapters.get(key);
      if (found === undefined) {
        found = env.ask(name, chapter);
        chapters.set(key, found);
      }
      return found;
    },
    show: (message) => env.paint(message),
    forget: () => {
      chapters.clear();
      revision.setState((now) => now + 1);
    },
  };
}
