// The router of the page (#1281): TanStack Router, with the routes in code (no code generator). The
// site root is its base path, so a site works under any path on any static host. The routes:
//
// - `<root>/`: the player with the first video;
// - `<root>/<video>/<path>` for each view of `VIEWS` (@beff/aula-video, the one list of the views
//   and their paths, which `aula site` and `aula web` read too): the player at `<video>/`, the
//   article at `<video>/article/`, the slides at `<video>/slides/`. Each route names its view in its static data. A view reads
//   the loaded video, as the player does (#1283): no route reads a file of its own.
//
// `<path>/index.html` is the same page: the router replaces it with `<path>/`. The hash of a URL is
// never a route: it is a section of the article (`#c<n>`, `#c<n>p<m>`). The router scrolls to it
// after the article shows (and the article scrolls to it when it shows late, #1283), and gives
// each entry of the history its scroll back (Back, Forward); a scroll the browser clamped
// because the document was still growing is applied again as it grows (`keepRestoredScroll`).
// A path that no route has (a
// deeper path, as `<video>/a/b/`) is the router's own "not found", at the root route: it is an
// error (root.tsx).
//
// `aula site` writes the app page at each path (ADR 04), so a path opens cold on any host; a path
// that the site does not have is the 404 of the host. After the first load, each move is in the
// browser. The app reads the place of the URL through `appRouter` (route.ts).

import {
  createBrowserHistory,
  createRootRoute,
  createRoute,
  createRouter,
  type ParsedLocation,
  redirect,
  type RouterHistory,
} from "@tanstack/react-router";

import { type ViewName, VIEWS } from "@beff/aula-video";

import type { Place, Router } from "../route.ts";
import type { ReactNode } from "react";

import { Article } from "./article.tsx";
import { Failed, NotFound, Root } from "./root.tsx";
import { Slides } from "./slides.tsx";

/** The data of a view, which its route loads before it shows: the view itself. What the view
 * shows (the article's text, #1283) comes from the loaded video in the shell. */
export type ViewData = { view: "video" } | { view: "article" } | { view: "slides" };

/** What each view of `VIEWS` shows in the app: its component beside the player (none: the player
 * is the view) and its data. */
const VIEW_PAGES: {
  [V in ViewName]: {
    component?: (() => ReactNode) | null | undefined;
    load(): Promise<Extract<ViewData, { view: V }>>;
  };
} = {
  video: { load: () => Promise.resolve({ view: "video" }) },
  article: {
    component: Article,
    load: () => Promise.resolve({ view: "article" }),
  },
  slides: {
    component: Slides,
    load: () => Promise.resolve({ view: "slides" }),
  },
};

const rootRoute = createRootRoute({
  component: Root,
  notFoundComponent: NotFound,
  errorComponent: Failed,
});

/** The list: the player with the first video. */
const listRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  staticData: { view: "video" },
  loader: (): Promise<ViewData> => VIEW_PAGES.video.load(),
});
const listFile = createRoute({
  getParentRoute: () => rootRoute,
  path: "/index.html",
  staticData: { view: "video" },
  beforeLoad: () => {
    throw redirect({ to: "/", replace: true });
  },
});

/** The route of the view `view` of a video, at its path below the folder of the video, and the
 * route of its `index.html`, which goes to its folder. */
function viewRoutes(spec: (typeof VIEWS)[number]) {
  const view: ViewName = spec.name;
  const folder = `/$video/${spec.path}` as const;
  const page = createRoute({
    getParentRoute: () => rootRoute,
    path: folder,
    staticData: { view },
    loader: (): Promise<ViewData> => VIEW_PAGES[view].load(),
    ...(VIEW_PAGES[view].component == null ? {} : { component: VIEW_PAGES[view].component }),
  });
  const file = createRoute({
    getParentRoute: () => rootRoute,
    path: `${folder}index.html`,
    staticData: { view },
    beforeLoad: ({ params }) => {
      throw redirect({ to: folder, params, replace: true, hash: true });
    },
  });
  return [page, file] as const;
}

const routeTree = rootRoute.addChildren([listRoute, listFile, ...VIEWS.flatMap((view) => viewRoutes(view))]);

/** The keys that scroll the page. */
const SCROLL_KEYS: ReadonlySet<string> = new Set([" ", "ArrowDown", "ArrowUp", "End", "Home", "PageDown", "PageUp"]);

/** The slice of the window that keeping a restored scroll needs: the entry file passes its
 * `window`, as it passes it whole to `startApp` (services.ts). A router of a test (in memory)
 * gets none, and keeps nothing. */
export interface ScrollPlatform {
  readonly scrollY: number;
  scrollTo(options: { top: number }): void;
  addEventListener: Window["addEventListener"];
  removeEventListener: Window["removeEventListener"];
  requestAnimationFrame(callback: (time: number) => void): number;
  ResizeObserver: new (callback: () => void) => {
    observe(target: Element): void;
    disconnect(): void;
  };
  document: Document;
}

// oxlint-disable-next-line no-underscore-dangle -- TanStack keys its history entries by `__TSR_key`, in its defaultGetScrollRestorationKey.
const keyOf = (location: ParsedLocation): string => location.state.__TSR_key ?? location.href;

/** Gives a history entry its scroll back in full, not only as far as the document has grown
 * when the entry renders (#1436). TanStack's restoration (`scrollRestoration: true`) applies
 * the saved scroll once, when the route renders: if the document is then still shorter than
 * its final height — the article's text arrives with the build, fonts and stills settle
 * after — the browser clamps the scroll to the shorter maximum and nothing applies the rest,
 * so Back from the player left the reader short of their place in Firefox (52 px in the
 * failing trace, with every size after it final). The router therefore also keeps the window
 * scroll of each entry as it leaves it (keyed as TanStack keys its entries), and when a
 * navigation lands on a saved entry short of its target, it applies the target again as the
 * document grows (a resize observer on the document, and one frame), until the target is
 * reached. A font swap or a still that lands changes the document's size, so the observer
 * sees it grow then too.
 *
 * The reader always wins: a manual scroll — the wheel, a touch, a scrolling key, a pointer
 * on the page, or a scrollbar drag (a scroll that is none of ours) — cancels the chase at
 * once and the place stays where the reader put it. The next navigation cancels it too. A
 * hash target is never chased: the router and the article own the section scroll. Only the
 * window scroll is kept, which is the page's one scroll; boxes with their own scroll keep
 * TanStack's. */
function keepRestoredScroll(router: SiteRouter, platform: ScrollPlatform): void {
  const saved = new Map<string, number>();
  let chase:
    | {
        target: number;
        landed: number | null | undefined;
        expecting: boolean;
        observer: { observe(target: Element): void; disconnect(): void };
        off: (() => void)[];
      }
    | null
    | undefined = null;
  const stop = (): void => {
    if (!chase) return;
    chase.observer.disconnect();
    for (const off of chase.off) off();
    chase = null;
  };
  const apply = (): void => {
    if (!chase) return;
    if (platform.scrollY >= chase.target) {
      stop();
      return;
    }
    chase.expecting = true;
    platform.scrollTo({ top: chase.target });
    platform.requestAnimationFrame(() => {
      if (!chase) return;
      chase.expecting = false;
      chase.landed = platform.scrollY;
      if (platform.scrollY >= chase.target) stop();
    });
  };
  router.subscribe("onBeforeLoad", (event) => {
    stop();
    if (event.fromLocation) saved.set(keyOf(event.fromLocation), platform.scrollY);
  });
  router.subscribe("onRendered", (event) => {
    stop();
    if (event.toLocation.hash) return;
    const target = saved.get(keyOf(event.toLocation));
    if (!target) return;
    const off: (() => void)[] = [];
    const manual = (): void => stop();
    const listen = (add: () => void, remove: () => void): void => {
      add();
      off.push(remove);
    };
    chase = {
      target,
      landed: null,
      expecting: false,
      observer: new platform.ResizeObserver(() => apply()),
      off,
    };
    chase.observer.observe(platform.document.documentElement);
    if (platform.document.body) chase.observer.observe(platform.document.body);
    listen(
      () => platform.addEventListener("wheel", manual, { capture: true, passive: true }),
      () => platform.removeEventListener("wheel", manual, { capture: true }),
    );
    listen(
      () => platform.addEventListener("touchmove", manual, { capture: true, passive: true }),
      () => platform.removeEventListener("touchmove", manual, { capture: true }),
    );
    listen(
      () => platform.addEventListener("pointerdown", manual, { capture: true }),
      () => platform.removeEventListener("pointerdown", manual, { capture: true }),
    );
    const pressed = (down: KeyboardEvent): void => {
      if (SCROLL_KEYS.has(down.key)) manual();
    };
    listen(
      () => platform.addEventListener("keydown", pressed, { capture: true }),
      () => platform.removeEventListener("keydown", pressed, { capture: true }),
    );
    const scrolled = (): void => {
      if (!chase || chase.expecting) return;
      // The first landing is TanStack's own restore (clamped or not); a later one that is
      // not ours is the reader dragging the scrollbar.
      if (chase.landed == null) chase.landed = platform.scrollY;
      else if (platform.scrollY !== chase.landed) manual();
    };
    listen(
      () => platform.addEventListener("scroll", scrolled, { capture: true }),
      () => platform.removeEventListener("scroll", scrolled, { capture: true }),
    );
    platform.requestAnimationFrame(() => apply());
  });
}

/** The router of the site at `root` (`siteRoot`). `history` is the browser's by default; the
 * tests give one in memory. `platform` is the entry's window, for keeping a restored scroll
 * in full (`keepRestoredScroll`); a router of a test gets none. */
export function siteRouter(
  root: URL,
  history: RouterHistory = createBrowserHistory(),
  platform?: ScrollPlatform | null | undefined,
) {
  const router = createRouter({
    routeTree,
    history,
    basepath: root.pathname,
    trailingSlash: "always",
    scrollRestoration: true,
    // A path of no route is not found at the root: no route of a video takes a deeper path.
    notFoundMode: "root",
    // An error of a route goes up to the error screen of the page (`Failed`).
    disableGlobalCatchBoundary: true,
  });
  if (platform) keepRestoredScroll(router, platform);
  return router;
}

export type SiteRouter = ReturnType<typeof siteRouter>;

/** The place of the URL that `router` shows: the view of its route, and its video. */
export function placeOf(router: SiteRouter): Place {
  const leaf = router.matchRoutes(router.state.location).at(-1);
  const view = leaf?.staticData.view;
  if (leaf == null || view == null) throw new Error(`the page has no view at ${router.state.location.href}`);
  const params: Partial<Record<string, string>> = leaf.params;
  return { video: params["video"] == null ? null : params["video"], view };
}

/** The router of the app (route.ts) on `router`. */
export const appRouter = (router: SiteRouter): Router => ({
  current: () => placeOf(router),
  push: (name) => {
    const place = placeOf(router);
    if (place.video === name && place.view === "video") return;
    void router.navigate({ to: "/$video/", params: { video: name } });
  },
  changed: (changed) => {
    router.subscribe("onResolved", () => {
      changed();
    });
  },
});

declare module "@tanstack/react-router" {
  interface Register {
    router: SiteRouter;
  }
  interface StaticDataRouteOption {
    /** The view that the route shows. */
    view?: ViewName | null | undefined;
  }
}
