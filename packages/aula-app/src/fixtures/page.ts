// The whole page on happy-dom for the render tests (`*.dom.test.ts`): the player island (view.ts)
// and the React part beside it (src/pages/), on a router in memory at a path of the site. No
// engine, no voice: a call to a voice fails the test.

import { createMemoryHistory } from "@tanstack/react-router";
import { flushSync } from "react-dom";
import type { Root } from "react-dom/client";

import type { ArticleData, PlayerTheme } from "@beff/aula-video";
import { MARKUP } from "../markup.ts";
import { mountPages } from "../pages/mount.tsx";
import { appRouter, type SiteRouter, siteRouter } from "../pages/router.ts";
import type { SettingStore } from "../settings.ts";
import type { Outside } from "../ui/edge.ts";
import { articleStills } from "../stills.ts";
import { Page } from "../view.ts";

/** A store that keeps nothing. */
const store: SettingStore = { getItem: () => null, setItem: () => undefined, removeItem: () => undefined };

const noVoice = (): never => {
  throw new Error("the page used a voice");
};

/** What the app gives the page, with no voice. */
const outside: Outside = {
  settings: store,
  prepare: noVoice,
  cancelLoad: noVoice,
  expect: noVoice,
  useVoice: noVoice,
  useSpeed: noVoice,
  useTuning: noVoice,
};

/** The page, and what the React part asked of the app. */
export interface TestPage {
  page: Page;
  router: SiteRouter;
  root: Root;
  /** The articles that showed, with the fields of their themes. */
  articles: { name: string; theme: PlayerTheme }[];
  /** The number of times that the view of the URL showed its content (the splash ends). */
  settled(): number;
  /** The chapters whose stills the article asked for, as `<video>/<chapter>`. */
  stilled: string[];
}

/** The site root of the tests. */
const ROOT = new URL("https://host.example/site/");

/** The page at `path` of the site (from its root, as `start-here/`), with the data `data` of the
 * article of each video. The router loads the route before React renders it. The still of a
 * paragraph is a URL `still:<n>`, with the alt text "notes of <chapter>.<paragraph>". */
export async function openPage(path: string, data: Record<string, ArticleData> = {}): Promise<TestPage> {
  document.body.innerHTML = MARKUP;
  const page = new Page(document, outside);
  const router = siteRouter(
    ROOT,
    {
      article: (video) => {
        const article = data[video];
        return article === undefined ? Promise.reject(new Error(`no article for ${video}`)) : Promise.resolve(article);
      },
    },
    createMemoryHistory({ initialEntries: [`${ROOT.pathname}${path}`] }),
  );
  await router.load();
  // The view of the URL shows, as the app shows it (app.ts).
  const app = appRouter(router);
  page.showView(app.current().view);
  app.changed(() => {
    page.showView(app.current().view);
  });
  const articles: { name: string; theme: PlayerTheme }[] = [];
  const settled = { count: 0 };
  const stilled: string[] = [];
  const painted = { count: 0 };
  const stills = articleStills({
    ask: (name, chapter) => {
      stilled.push(`${name}/${String(chapter)}`);
      const paragraphs = data[name]?.chapters[chapter]?.paragraphs ?? [];
      const at = paragraphs.map((_, p) => p);
      const scene = new Uint8Array(new ArrayBuffer(0));
      return Promise.resolve({ scene, frames: at, alts: at.map((p) => `notes of ${String(chapter)}.${String(p)}`) });
    },
    paint: (_scene, frames) => Promise.resolve(frames.map((frame) => new Blob([String(frame)]))),
    url: () => Promise.resolve(`still:${String((painted.count += 1))}`),
    drop: () => undefined,
  });
  const shell = page.shell({
    article: (name, theme) => {
      articles.push({ name, theme });
    },
    settled: () => {
      settled.count += 1;
    },
    changed: () => undefined,
    stills,
  });
  const root = flushSync(() => mountPages(document, shell, router));
  return { page, router, root, articles, settled: () => settled.count, stilled };
}

/** Runs `change` (a call of the island, or an event of the viewer), and shows its result in the
 * React part at once. */
export const shown = (change: () => void): void => {
  flushSync(change);
};
