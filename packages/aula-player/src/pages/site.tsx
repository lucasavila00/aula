// The React part of a page of a site, on the router of the site. The player island (the app) is in `main` before React
// starts; the root route puts the view of the URL and the side column beside it (root.tsx).

import { createBrowserHistory, RouterProvider } from "@tanstack/react-router";

import type { ReactPart, Shell } from "../shell.ts";
import { commit, mount } from "./mount.tsx";
import { appRouter, type RoutesShell, type ScrollPlatform, siteRouter } from "./router.tsx";

/** Shows the page of the URL of `window`, in the site at `root`, with the shell `shell` of its components. The router keeps a restored scroll in full on this window (`keepRestoredScroll` of router.tsx). */
export async function showPages(
  shell: Pick<Shell, RoutesShell>,
  root: URL,
  window: ScrollPlatform,
): Promise<ReactPart> {
  const router = siteRouter(shell, root, createBrowserHistory(), window);
  // The router loads the route first, so React shows the whole page one time.
  await router.load();
  mount(window.document, <RouterProvider router={router} />);
  return { router: appRouter(router), commit };
}
