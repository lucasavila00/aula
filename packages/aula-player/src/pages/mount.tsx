// The React part of the page (#1281): one React root for each load of the page, on the router of
// the site. The player island (the app) is in `main` before React starts; the root route puts the
// view of the URL and the side column beside it (root.tsx). An edit of the files (`aula web`) loads
// the data of the route again.

import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";

import type { Capabilities } from "@beff/diy";

import type { ChangesCapability } from "../shell.ts";
import type { SiteRouter } from "./router.tsx";

/** Renders the views of `router` in `document`, beside the player; the root of React. */
export function mountPages(
  capabilities: Capabilities<ChangesCapability>,
  document: Document,
  router: SiteRouter,
): Root {
  // The root of React: it renders nothing of its own, only the portal into `main`.
  const container = document.createElement("div");
  container.hidden = true;
  document.body.append(container);
  capabilities.changes.changed(() => {
    void router.invalidate();
  });
  const root = createRoot(container);
  root.render(
    <StrictMode>
      <RouterProvider router={router} />
    </StrictMode>,
  );
  return root;
}
