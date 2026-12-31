// The React part of a page of a site, on the router of the site. The player island (the app) is in `main` before React
// starts; the root route puts the view of the URL and the side column beside it (root.tsx).

import { createBrowserHistory, RouterProvider } from "@tanstack/react-router";
import type { Root } from "react-dom/client";

import type { ReactPart, Shell } from "../shell.ts";
import { commit, mount } from "./mount.tsx";
import { appRouter, type RoutesShell, type ScrollPlatform, type SiteRouter, siteRouter } from "./router.tsx";

/** Shows the views of `router` in `document`, beside the player; the root of React. */
export const mountPages = (document: Document, router: SiteRouter): Root =>
  mount(document, <RouterProvider router={router} />);

/** Shows the page of the URL of `window`, in the site at `root`, with the shell `shell` of its components. `rootOf` is that of
 * `appRouter`. The router keeps a restored scroll in full on this window (`keepRestoredScroll` of router.tsx). */
export async function showPages(
  shell: Pick<Shell, RoutesShell>,
  root: URL,
  rootOf: ((video: string) => URL) | null | undefined,
  window: ScrollPlatform,
): Promise<ReactPart> {
  const router = siteRouter(shell, root, createBrowserHistory(), window);
  // The router loads the route first, so React shows the whole page one time.
  await router.load();
  mountPages(window.document, router);
  return { router: appRouter(router, rootOf), commit };
}
