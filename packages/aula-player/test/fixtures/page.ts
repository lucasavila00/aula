// The whole page on happy-dom for the render tests (`*.dom.test.ts`): the player island (view.ts)
// and the React part beside it (src/pages/), on a router in memory at a path of the site. No
// engine, no voice: a call to a voice fails the test. The loaded video that the article reads
// (#1283) is what each test gives the page with `chapters` and `paragraphs`, as the player does.

import { createMemoryHistory } from "@tanstack/react-router";
import { flushSync } from "react-dom";
import type { Root } from "react-dom/client";

import type { Listing, NarrationLanguage } from "aula-engine";
import { getVideosMemoized } from "../../src/saved/page-videos.ts";
import { uiStrings } from "../../src/ui-catalog/index.ts";

import { markup } from "../../src/markup.ts";
import { browserMode } from "../../src/page-mode.ts";
import { getSideMemoized } from "../../src/page-views.ts";
import { commit } from "../../src/pages/mount.tsx";
import { mountPages } from "../../src/pages/site.tsx";
import type { Player } from "../../src/player.ts";
import { appRouter, type ScrollPlatform, type SiteRouter, siteRouter } from "../../src/pages/router.tsx";
import type { SettingStore } from "../../src/settings.ts";
import type { ReactPart, Shell } from "../../src/shell.ts";
import type { Outside } from "../../src/ui/edge.ts";
import type { ToSlide } from "../../src/render/protocol.ts";
import { getSlidesMemoized, type Slides } from "../../src/slides.ts";
import { getStillsMemoized } from "../../src/stills.ts";
import { Page } from "../../src/view.ts";
import { playlistListing, video } from "./listing.ts";
import { MIX } from "./voices.ts";
import type { BuildFacts } from "../../src/build-facts.ts";

import { fakePageBag, paragraphTimes } from "./page-bag.ts";

/** What made the player of a test. */
export const BUILD: BuildFacts = { aula: "0.56.2", commit: "53220c158".padEnd(40, "0") };

/** A store that keeps nothing. */
const store: SettingStore = { getItem: () => null, setItem: () => undefined, removeItem: () => undefined };

const noVoice = (): never => {
  throw new Error("the page used a voice");
};

/** A player that does nothing: the controls of a fixture page are wired to it, as the app wires
 * them to its player, so a key or a click on a page of an earlier test in the same worker (the
 * tests share one, `isolate: false`) sends its event to it and does nothing, instead of failing
 * on a page with no player wired. */
const fakePlayer: Player = {
  choose: () => undefined,
  toggle: () => undefined,
  play: () => undefined,
  pause: () => undefined,
  seek: () => undefined,
  chapter: () => undefined,
  go: () => undefined,
  paragraph: () => null,
  position: () => 0,
  plays: () => false,
  place: () => ({ chapter: 0, seconds: 0 }),
  unlock: () => undefined,
  expect: () => undefined,
  speed: () => undefined,
  tick: () => null,
};

/** What the app gives the page, with no voice. */
const outside: Outside = {
  settings: store,
  expect: noVoice,
  useVoice: noVoice,
  useSpeed: noVoice,
  useMix: noVoice,
};

/** The text of a loaded video that the stills of the fixture paint: the titles of its timeline
 * (the title card first, then each heading) and the text of each paragraph of each chapter, by
 * chapter index (the title card first, with none). */
export interface LoadedText {
  titles: string[];
  paragraphs: string[][];
}

/** The text of the loaded video intro (#1283). */
export const LOADED: LoadedText = {
  titles: ["Intro", "A dot appears", "Two dots"],
  paragraphs: [[], ["A dot appears.", "It moves."], ["Two dots."]],
};

/** A site of one playlist "Course" with the videos intro and rates. */
export const COURSE = playlistListing("Course", [video("intro", "Intro"), video("rates", "Rates")]);

/** The page, and what the React part asked of the app. */
export interface TestPage {
  page: Page;
  /** The shell of the page: what React gets. */
  shell: Shell;
  router: SiteRouter;
  root: Root;
  /** The number of times that the view of the URL showed its content (the splash ends). */
  settled(): number;
  /** The stills that the article asked for, as `<video>/<chapter>.<paragraph>`. */
  stilled: string[];
  /** The chapters whose slides the slides page asked for, as `<video>/<chapter>`, and the
   * slide frames it painted, in order. */
  slid: { asked: string[]; shown: Extract<ToSlide, { kind: "show" }>[] };
  /** Lets a chapter whose slides a test holds (`heldChapters` of `openPage`) answer. */
  releaseSlides(chapter: number): void;
}

/** An `IntersectionObserver` that tells one time that its elements are out of the view. */
class OutOfView {
  constructor(tell: (entries: readonly IntersectionObserverEntry[]) => void) {
    queueMicrotask(() => {
      tell([]);
    });
  }
  observe(): void {}
  disconnect(): void {}
}

/** The site root of the tests. */
const ROOT = new URL("https://host.example/site/");

/** The island of the page on the markup of `language`, and its shell: the paragraphs
 * of each loaded video `loaded` give its stills and its slides. The still of a paragraph is a URL
 * `still:<n>`, with the alt text "notes of <chapter>.<paragraph>". No route and no React. */
export function pageShell(
  loaded: Record<string, LoadedText>,
  given: Outside | undefined | null,
  heldChapters: number[],
  language: NarrationLanguage,
): Omit<TestPage, "router" | "root"> & { slides: Slides } {
  document.body.innerHTML = markup(uiStrings(language));
  const settled = { count: 0 };
  const stilled: string[] = [];
  const painted = { count: 0 };
  const slid: TestPage["slid"] = { asked: [], shown: [] };
  /** The gates of the chapters a test holds: their slides answer only at `releaseSlides`. */
  const gates = new Map<number, { promise: Promise<void>; release: () => void }>(
    heldChapters.map((chapter) => {
      const { promise, resolve } = Promise.withResolvers<void>();
      return [chapter, { promise, release: resolve }];
    }),
  );
  let clock = 0;
  const capabilities = fakePageBag({
    document,
    videos: {
      still: (name, chapter, paragraph) => {
        stilled.push(`${name}/${String(chapter)}.${String(paragraph)}`);
        return Promise.resolve({ picture: new Blob(), alt: `notes of ${String(chapter)}.${String(paragraph)}` });
      },
      slides: async (name, chapter, key) => {
        slid.asked.push(`${name}/${String(chapter)}`);
        const gate = gates.get(chapter);
        if (gate) await gate.promise;
        const paragraphs = loaded[name]?.paragraphs[chapter] ?? [];
        return {
          key,
          cardSeconds: 0,
          paragraphs: paragraphs.map((text, p) =>
            paragraphTimes({
              text,
              stillSeconds: p,
              windowSeconds: [p, p + 1],
              alt: `notes of ${String(chapter)}.${String(p)}`,
              textSeconds: 0.1 * p,
            }),
          ),
        };
      },
    },
    render: {
      slide: (message) => {
        if (message.kind === "show") slid.shown.push(message);
        return Promise.resolve();
      },
    },
    // A fake frame clock: each animation frame is one second after the one before, so a move
    // between slides (8 s, #1350) takes nine frames.
    frame: (callback) => {
      clock += 1000;
      queueMicrotask(() => {
        callback(clock);
      });
    },
    blobUrl: () => Promise.resolve(`still:${String((painted.count += 1))}`),
  });
  const view = document.defaultView;
  if (view == null) throw new Error("the document has no window");
  // happy-dom has no layout: no element is in the view.
  Object.defineProperty(view, "IntersectionObserver", { configurable: true, value: OutOfView });
  const page = new Page(
    document,
    given ?? outside,
    getSideMemoized(capabilities),
    undefined,
    uiStrings(language),
    language,
    "full",
    browserMode(view),
    true,
  );
  page.send({ type: "mix", mix: MIX });
  page.wire(fakePlayer, () => undefined);
  const stills = getStillsMemoized(capabilities);
  const slides = getSlidesMemoized(capabilities);
  const shell = page.shell({
    stills: () => stills,
    slides: () => slides,
    picture: (files, thumbnail, width) => getVideosMemoized(capabilities).picture(files, thumbnail, width),
    splash: {
      settled: () => {
        settled.count += 1;
      },
    },
    build: BUILD,
  });
  return {
    page,
    shell,
    slides,
    settled: () => settled.count,
    stilled,
    slid,
    releaseSlides: (chapter) => gates.get(chapter)?.release(),
  };
}

/** The page at `path` of the site (from its root, as `start-here/`), with the shell of `pageShell`. The
 * router loads the route before React renders it. */
export async function openPage(
  path: string,
  loaded: Record<string, LoadedText>,
  given: Outside | undefined | null,
  heldChapters: number[],
  language: NarrationLanguage,
  platform?: ScrollPlatform | null | undefined,
): Promise<TestPage> {
  const bag = pageShell(loaded, given, heldChapters, language);
  const { page, shell, slides } = bag;
  const router = siteRouter(
    shell,
    ROOT,
    createMemoryHistory({ initialEntries: [`${ROOT.pathname}${path}`] }),
    platform,
  );
  await router.load();
  // The view of the URL shows, and the slides follow it, as the app starts (app.ts).
  const app = appRouter(router, null);
  const placed = (): void => {
    const place = app.current();
    page.showView(place.view);
    slides.placed(place);
  };
  placed();
  app.changed(placed);
  // The keys of the slides, on the document, as the app listens (app.ts). The page of an earlier
  // test in the same worker keeps its listener: its slides have no canvas, so it does nothing.
  document.addEventListener("keydown", (event) => {
    slides.key(event);
  });
  const root = mountPages(document, router);
  page.mounted({ router: app, commit });
  return {
    page,
    shell,
    router,
    root,
    settled: bag.settled,
    stilled: bag.stilled,
    slid: bag.slid,
    releaseSlides: bag.releaseSlides,
  };
}

/** The React part of a page of a test that stays at one video: the test renders it. */
export const REACT: ReactPart = {
  router: { current: () => ({ video: "intro", view: "video" }), push: () => undefined, changed: () => undefined },
  commit,
};

/** Runs `change` (a call of the island, or an event of the viewer), and shows its result in the
 * React part at once. */
export const showSync = (change: () => void): void => {
  flushSync(change);
};

/** Gives `page` the list `listing`, and its video intro chosen and loaded, as the build gives them: its
 * timeline and the text `text`, with the text of the video as Markdown (`markdown`). */
export const showIntro = (page: Page, listing: Listing, text: LoadedText, markdown: string): void => {
  showSync(() => {
    page.videos(listing);
    page.pick("intro");
    page.chapters(
      text.titles.map((title, at) => ({ title, start: at })),
      text.titles.length,
    );
    page.article(text.paragraphs, markdown);
  });
};
