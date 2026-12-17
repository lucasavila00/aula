// The router of the page (#1281): TanStack Router, with the routes in code (no code generator). The
// site root is its base path, so a site works under any path on any static host. The routes:
//
// - `<root>/`: the landing page of a library, the page of a root series, or the player of a root
//   video;
// - `<root>/<series>/`: the page of a series of a library. It is the route of the player of a
//   video: a series and a video share the one namespace of the ids, and the list of the site
//   tells which one an id is (`useListPage` of library.tsx);
// - `<root>/<video>/<path>` for each view of `VIEWS` (aula-video, the one list of the views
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
  createRootRoute,
  createRoute,
  createRouter,
  type ParsedLocation,
  redirect,
  type RouterHistory,
} from "@tanstack/react-router";

import { type ViewName, VIEWS } from "aula-site";

import type { Place, Router } from "../route.ts";
import type { ReactNode } from "react";

import type { Capabilities } from "@beff/diy";

import { Article, type ArticleCapability } from "./article.tsx";
import { Failed, NotFound, Root, type RootCapability } from "./root.tsx";
import { Slides, type SlidesViewCapability } from "./slides.tsx";

/** The data of a view, which its route loads before it shows: the view itself. What the view
 * shows (the article's text, #1283) comes from the loaded video in the side state. */
export type ViewData = { view: "video" } | { view: "article" } | { view: "slides" };

/** What the routes use: the root route and the views. */
export type RoutesCapability = RootCapability | ArticleCapability | SlidesViewCapability;

/** The routes of the site, with the capabilities of their components. */
function routeTree(capabilities: Capabilities<RoutesCapability>) {
  /** What each view of `VIEWS` shows in the app: its component beside the player (none: the
   * player is the view) and its data. */
  const viewPages: {
    [V in ViewName]: {
      component?: (() => ReactNode) | null | undefined;
      load(): Promise<Extract<ViewData, { view: V }>>;
    };
  } = {
    video: { load: () => Promise.resolve({ view: "video" }) },
    article: {
      component: () => <Article capabilities={capabilities} />,
      load: () => Promise.resolve({ view: "article" }),
    },
    slides: {
      component: () => <Slides capabilities={capabilities} />,
      load: () => Promise.resolve({ view: "slides" }),
    },
  };

  const rootRoute = createRootRoute({
    component: () => <Root capabilities={capabilities} />,
    notFoundComponent: NotFound,
    errorComponent: Failed,
  });

  /** The root of the site: the landing page, the page of a root series, or the player of a root
   * video (`useListPage` of library.tsx). */
  const listRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/",
    staticData: { view: "video" },
    loader: (): Promise<ViewData> => viewPages.video.load(),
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
  const viewRoutes = (spec: (typeof VIEWS)[number]) => {
    const view: ViewName = spec.name;
    const folder = `/$video/${spec.path}` as const;
    const page = createRoute({
      getParentRoute: () => rootRoute,
      path: folder,
      staticData: { view },
      loader: (): Promise<ViewData> => viewPages[view].load(),
      ...(viewPages[view].component == null ? {} : { component: viewPages[view].component }),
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
  };

  return rootRoute.addChildren([listRoute, listFile, ...VIEWS.flatMap((view) => viewRoutes(view))]);
}

/** The keys that scroll the page. */
const SCROLL_KEYS: ReadonlySet<string> = new Set([" ", "ArrowDown", "ArrowUp", "End", "Home", "PageDown", "PageUp"]);

/** The slice of the window that keeping a restored scroll needs: the entry file passes its
 * `window`, as it passes it whole to `createApp` (services.ts). A router of a test (in memory)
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
 * navigation lands on a saved entry, it keeps applying the target exactly as far from it as
 * the scroll is, whenever the document changes size (a resize observer on the document, and
 * one frame): reaching the target once is not the end of the chase, because a later layout
 * change can move the scroll again — the browser clamps it to a still shorter maximum, or
 * anchors it to content that moved as the document grew or shrank — and only a correction
 * after that last change gives the entry its scroll back in full (#1481: the chase stopped
 * at the first reach, at a fractional position the pre-layout document allowed, and the
 * settling layout then moved the scroll and nothing applied the target again). A font swap
 * or a still that lands changes the document's size, so the observer sees it then too. Each
 * apply also verifies its landing in the next frame: if the document grew since the apply,
 * or the scroll moved under it (a layout change in the same frame as the applies, whose
 * resize the observer may then never deliver), the target is applied again at once instead
 * of waiting for an event that may not come.
 *
 * The reader always wins: a manual scroll — the wheel, a touch, a scrolling key, a pointer
 * on the page, or a scrollbar drag (a scroll of the page that is none of ours and arrives
 * with the document's size unchanged) — cancels the chase at once and the place stays where
 * the reader put it. The next navigation cancels it too. A hash target is never chased: the
 * router and the article own the section scroll. Only the window scroll is kept, which is
 * the page's one scroll; boxes with their own scroll keep TanStack's. */
function keepRestoredScroll(router: SiteRouter, platform: ScrollPlatform): void {
  const saved = new Map<string, number>();
  /** The size of the document's scrollable area, as the chase last saw it: a scroll that
   * arrives with a new size is the layout moving the scroll (the browser anchoring it to
   * content that moved, or clamping it to the new maximum), not the reader scrolling,
   * which changes no size. */
  const documentSize = (): string => {
    const area = platform.document.documentElement;
    return `${String(area.scrollWidth)}x${String(area.scrollHeight)}`;
  };
  /** The most the page can scroll: a landing there is an apply the shorter document clamped,
   * not a place the reader chose. */
  const maxScroll = (): number => {
    const area = platform.document.documentElement;
    return area.scrollHeight - area.clientHeight;
  };
  type Chase = {
    /** The key of the entry being restored (as TanStack keys it). */
    key: string;
    target: number;
    /** Where our last apply landed, read in its frame: the place a scroll that is none of
     * ours is measured against. */
    landed: number | null | undefined;
    /** Applies whose frame has not run yet: their scroll events are ours, and a frame that
     * belongs to an older apply of the same chase must not clear this early (two applies
     * in one frame, the resize observer's and the first frame's, queue two frames). */
    pending: number;
    /** The document size at the last apply. */
    size: string;
    /** A landing already moved once with the size unchanged and was corrected blindly: a
     * second such move in a row is the reader dragging the scrollbar, whose place wins. */
    dragged: boolean;
    observer: { observe(target: Element): void; disconnect(): void };
    off: (() => void)[];
  };
  let chase: Chase | null | undefined = null;
  function stopFor(self: Chase): void {
    if (chase !== self) return;
    self.observer.disconnect();
    for (const off of self.off) off();
    chase = null;
  }
  function stop(): void {
    if (chase) stopFor(chase);
  }
  function apply(self: Chase): void {
    if (chase !== self) return;
    self.size = documentSize();
    if (platform.scrollY === self.target) {
      self.landed = self.target;
      self.dragged = false;
      return;
    }
    self.pending += 1;
    platform.scrollTo({ top: self.target });
    platform.requestAnimationFrame(() => {
      // A frame of a chase a newer navigation replaced reads nothing for the new chase:
      // it belongs to this one, by the object it closed over.
      if (chase !== self) return;
      self.pending -= 1;
      const landedNow = platform.scrollY;
      const moved = landedNow !== self.landed;
      self.landed = landedNow;
      if (landedNow === self.target) {
        self.dragged = false;
        return;
      }
      // The document has grown since this apply (a layout change in the same frame as the
      // applies, whose resize the observer may not deliver again): apply the target
      // again now, with the new size. A landing at the most the page can scroll is a
      // clamped apply of a still shorter document: wait for it to grow (the observer
      // restarts the chase then); its size is left as this apply saw it, so a scroll
      // event of the settled layout is not mistaken for the reader's drag.
      if (documentSize() !== self.size) {
        self.dragged = false;
        apply(self);
        return;
      }
      if (landedNow >= maxScroll()) {
        self.dragged = false;
        return;
      }
      // The scroll moved under this apply with the size unchanged (the browser anchored
      // it as content moved, and its scroll event arrived while this apply was pending,
      // so it was ignored): correct it once. A second such move in a row is the reader
      // dragging the scrollbar, and their place wins.
      if (!moved) return;
      if (self.dragged) {
        stopFor(self);
        return;
      }
      self.dragged = true;
      apply(self);
    });
  }
  router.subscribe("onBeforeLoad", (event) => {
    const was = chase;
    stop();
    if (!event.fromLocation) return;
    const fromKey = keyOf(event.fromLocation);
    // A reload of the very entry a chase is restoring (a change of the site's files in
    // `aula web` invalidates the route) arrives here with the scroll still clamped short
    // of its target, or anchored away from it: saving that transient place would overwrite
    // the target, and the new chase would then restore only as far as the transient.
    if (was && was.key === fromKey && keyOf(event.toLocation) === fromKey) return;
    saved.set(fromKey, platform.scrollY);
  });
  router.subscribe("onRendered", (event) => {
    stop();
    if (event.toLocation.hash) return;
    const key = keyOf(event.toLocation);
    const target = saved.get(key);
    if (!target) return;
    const off: (() => void)[] = [];
    let self: Chase;
    const manual = (): void => stopFor(self);
    const listen = (add: () => void, remove: () => void): void => {
      add();
      off.push(remove);
    };
    self = {
      key,
      target,
      landed: null,
      pending: 0,
      size: documentSize(),
      dragged: false,
      observer: new platform.ResizeObserver(() => apply(self)),
      off,
    };
    chase = self;
    self.observer.observe(platform.document.documentElement);
    if (platform.document.body) self.observer.observe(platform.document.body);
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
      if (SCROLL_KEYS.has(down.key)) stopFor(self);
    };
    listen(
      () => platform.addEventListener("keydown", pressed, { capture: true }),
      () => platform.removeEventListener("keydown", pressed, { capture: true }),
    );
    const scrolled = (scrolledEvent: Event): void => {
      if (chase !== self || self.pending > 0) return;
      // Only the page's own scroll is the reader's: a box with its own scroll (the panel,
      // the playlist list) also fires its scroll events through this listener, with the
      // page unmoved, and must not end the chase or pose as its landing.
      if (scrolledEvent.target !== platform.document) return;
      // The first landing is TanStack's own restore (clamped or not).
      if (self.landed == null) {
        self.landed = platform.scrollY;
        return;
      }
      if (platform.scrollY === self.landed) return;
      // A scroll that is none of ours, with the document meanwhile grown or shrunk: the
      // browser moved the scroll as the layout changed under it. Apply the target again
      // instead of giving the restore up for lost.
      if (documentSize() !== self.size) {
        apply(self);
        return;
      }
      // The size is the same: the reader dragged the scrollbar, and their place wins.
      stopFor(self);
    };
    listen(
      () => platform.addEventListener("scroll", scrolled, { capture: true }),
      () => platform.removeEventListener("scroll", scrolled, { capture: true }),
    );
    platform.requestAnimationFrame(() => apply(self));
  });
}

/** The router of the site at `root` (`siteRoot`), whose route components take their capabilities
 * from `capabilities`. `history` is the browser's; the tests give one in memory. `platform` is the
 * entry's window, for keeping a restored scroll in full (`keepRestoredScroll`); a router of a test
 * gets none. */
export function siteRouter(
  capabilities: Capabilities<RoutesCapability>,
  root: URL,
  history: RouterHistory,
  platform?: ScrollPlatform | null | undefined,
) {
  const router = createRouter({
    routeTree: routeTree(capabilities),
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
  return { video: params["video"] == null ? null : params["video"], view, hash: router.state.location.hash };
}

/** The router of the app (route.ts) on `router`. */
export const appRouter = (router: SiteRouter): Router => ({
  current: () => placeOf(router),
  push: (name) => {
    const place = placeOf(router);
    if (place.video === name && place.view === "video") return;
    void router.navigate({ to: "/$video/", params: { video: name } });
  },
  slide: (video, id) => {
    void router.navigate({ to: "/$video/slides/", params: { video }, hash: id, replace: true });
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
