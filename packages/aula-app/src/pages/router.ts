// The router of the page (#1281): TanStack Router, with the routes in code (no code generator). The
// site root is its base path, so a site works under any path on any static host. The routes:
//
// | Path                       | View                                                       |
// | -------------------------- | ---------------------------------------------------------- |
// | `<root>/`                  | the player with the first video                            |
// | `<root>/<video>/`          | the player with that video                                 |
// | `<root>/<video>/article/`  | the article of that video, when its theme has `page.article` |
//
// `<path>/index.html` is the same page: the router replaces it with `<path>/`. The hash of a URL is
// never a route: it is a section of the article (`#c<n>`, `#c<n>p<m>`). The router scrolls to it
// after the article shows, and gives each entry of the history its scroll back (Back, Forward).
//
// `aula site` writes the app page at each path (ADR 04), so a path opens cold on any host; a path
// that the site does not have is the 404 of the host. After the first load, each move is in the
// browser. The app reads the place of the URL through `appRouter` (route.ts).

import {
  createBrowserHistory,
  createRootRouteWithContext,
  createRoute,
  createRouter,
  redirect,
  type RouterHistory,
} from "@tanstack/react-router";

import type { ArticleData, ViewName } from "@beff/aula-video";

import type { Place, Router } from "../route.ts";
import { Article } from "./article.tsx";
import { Failed, NotFound, Root } from "./root.tsx";

/** What the routes read: the data of the article of a video (`<video>/article.json`). */
export interface RouteContext {
  article(video: string): Promise<ArticleData>;
}

const rootRoute = createRootRouteWithContext<RouteContext>()({
  component: Root,
  notFoundComponent: NotFound,
  errorComponent: Failed,
});

/** The list: the player with the first video. */
const listRoute = createRoute({ getParentRoute: () => rootRoute, path: "/" });
const listFile = createRoute({
  getParentRoute: () => rootRoute,
  path: "/index.html",
  beforeLoad: () => {
    throw redirect({ to: "/", replace: true });
  },
});

/** The player of a video: the player island is the view, so the route renders nothing of its own. */
const videoRoute = createRoute({ getParentRoute: () => rootRoute, path: "/$video" });
const videoFile = createRoute({
  getParentRoute: () => rootRoute,
  path: "/$video/index.html",
  beforeLoad: ({ params }) => {
    throw redirect({ to: "/$video/", params, replace: true, hash: true });
  },
});

/** The article of a video: its loader reads `<video>/article.json`, and does not wait for the
 * engine. */
const articleRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/$video/article",
  loader: ({ params, context }) => context.article(params.video),
  component: Article,
});
const articleFile = createRoute({
  getParentRoute: () => rootRoute,
  path: "/$video/article/index.html",
  beforeLoad: ({ params }) => {
    throw redirect({ to: "/$video/article/", params, replace: true, hash: true });
  },
});

const routeTree = rootRoute.addChildren([listRoute, listFile, videoRoute, videoFile, articleRoute, articleFile]);

/** The router of the site at `root` (`siteRoot`), with `context`. `history` is the browser's by
 * default; the tests give one in memory. */
export function siteRouter(root: URL, context: RouteContext, history: RouterHistory = createBrowserHistory()) {
  return createRouter({
    routeTree,
    history,
    context,
    basepath: root.pathname,
    trailingSlash: "always",
    scrollRestoration: true,
    // An error of a route goes up to the error screen of the page (`Failed`).
    disableGlobalCatchBoundary: true,
  });
}

export type SiteRouter = ReturnType<typeof siteRouter>;

/** The view of each route that shows one, by the id of the route (its path). */
const VIEW_OF: ReadonlyMap<string, ViewName> = new Map([
  ["/", "video"],
  ["/index.html", "video"],
  ["/$video", "video"],
  ["/$video/index.html", "video"],
  ["/$video/article", "article"],
  ["/$video/article/index.html", "article"],
]);

/** The number of folders of `path`. */
const folders = (path: string): number => path.split("/").filter((part) => part !== "").length;

/** The place of the URL that `router` shows. A URL of no route is an error: the host has no page
 * at such a path. */
export function placeOf(router: SiteRouter): Place {
  const { location } = router.state;
  const leaf = router.matchRoutes(location).at(-1);
  const view = leaf === undefined ? undefined : VIEW_OF.get(leaf.routeId);
  // A path deeper than its route (`<video>/a/b/`) matches the route of its first folders: it is
  // not the route's own path.
  if (leaf === undefined || view === undefined || folders(leaf.routeId) !== folders(location.pathname))
    throw new Error(`the page has no view at ${location.href}`);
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
}
