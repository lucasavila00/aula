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
// each entry of the history its scroll back (Back, Forward).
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
    component?: () => ReactNode;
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
    ...(VIEW_PAGES[view].component === undefined ? {} : { component: VIEW_PAGES[view].component }),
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

/** The router of the site at `root` (`siteRoot`). `history` is the browser's by default; the
 * tests give one in memory. */
export function siteRouter(root: URL, history: RouterHistory = createBrowserHistory()) {
  return createRouter({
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
}

export type SiteRouter = ReturnType<typeof siteRouter>;

/** The place of the URL that `router` shows: the view of its route, and its video. */
export function placeOf(router: SiteRouter): Place {
  const leaf = router.matchRoutes(router.state.location).at(-1);
  const view = leaf?.staticData.view;
  if (leaf === undefined || view === undefined)
    throw new Error(`the page has no view at ${router.state.location.href}`);
  const params: Partial<Record<string, string>> = leaf.params;
  return { video: params["video"] ?? null, view };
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
    view?: ViewName;
  }
}
